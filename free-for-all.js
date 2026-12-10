(() => {
  'use strict';
  function config(input = {}) {
    const integer = (v, fallback, min, max) => Number.isInteger(v) && v >= min && v <= max ? v : fallback;
    const size = integer(input?.size, 4, 3, 16);
    return { size, rounds:integer(input?.rounds,3,1,16), qualify:integer(input?.qualify,2,1,size),
      points:Array.from({length:size}, (_,i)=>integer(input?.points?.[i],size-i,0,999)) };
  }
  function validPlaces(places, length) {
    if (!Array.isArray(places) || places.length !== length) return false;
    const sorted = [...places].sort((a,b)=>a-b);
    return sorted.every((p,i) => Number.isInteger(p) && (p === i+1 || (i>0 && p===sorted[i-1])));
  }
  function qualified(t, round) {
    const { qualify } = config(t.ffa);
    return round.matches.flatMap(m => m.teamIds.filter((_,i)=>m.places[i]<=qualify));
  }
  function makeRound(ids, index, size) {
    const count=Math.ceil(ids.length/size);
    const matches=Array.from({length:count},()=>({ id:crypto.randomUUID(),teamIds:[],places:null }));
    ids.forEach((id,i)=>matches[i%count].teamIds.push(id));
    return { name:'RONDA '+(index+1),format:'ffa',matches };
  }
  function prepare(t, ordered) {
    t.rounds = ordered.length>=2 ? [makeRound(ordered,0,config(t.ffa).size)] : [];
    records(t);
    return t.rounds;
  }
  function records(t) {
    const { points }=config(t.ffa), stats=new Map(t.teams.map(team=>[team.id,team]));
    for(const team of t.teams) Object.assign(team,{points:0,wins:0,losses:0,draws:0});
    for(const round of t.rounds || []) for(const m of round.matches) {
      if (!validPlaces(m.places,m.teamIds.length)) continue;
      m.teamIds.forEach((id,i)=>{
        const team=stats.get(id); if(!team)return;
        team.points+=points[m.places[i]-1] || 0;
        if(m.places[i]===1)team.wins++; else team.losses++;
      });
    }
  }
  function setPlaces(t,r,j,places) {
    const round=t.rounds[r], m=round?.matches[j];
    if(!m || !validPlaces(places,m.teamIds.length))return false;
    const before = t.rounds[r+1] && qualified(t,round);
    m.places=[...places];
    if(before && JSON.stringify(before)!==JSON.stringify(qualified(t,round)))t.rounds.splice(r+1);
    records(t);
    return true;
  }
  function advance(t) {
    const round=t.rounds.at(-1), options=config(t.ffa);
    if(!round || t.rounds.length>=options.rounds || round.matches.some(m=>!validPlaces(m.places,m.teamIds.length)))return null;
    const ids=qualified(t,round);
    if(ids.length<2)return null;
    const next=makeRound(ids,t.rounds.length,options.size);t.rounds.push(next);return next;
  }
  function standings(t) {
    const counts=new Map(t.teams.map(team=>[team.id,0]));
    for (const round of t.rounds) for(const m of round.matches) if(m.places) for(const id of m.teamIds) counts.set(id,counts.get(id)+1);
    let previous;
    return [...t.teams].sort((a,b)=>b.points-a.points || b.wins-a.wins).map((team,i)=>{
      const position=previous && team.points===previous.points && team.wins===previous.wins?previous.position:i+1;
      previous={...team,position,played:counts.get(team.id),won:team.wins,lost:team.losses,tied:0,gamesFor:0,gamesAgainst:0,status:counts.get(team.id)?'Disputado':'Pendiente'};
      return previous;
    });
  }
  function render(t,area,options) {
    const escape=options.escapeHtml, teams=new Map(t.teams.map(team=>[team.id,team.name]));
    const movable=options.save && !options.readOnly;
    const columns=t.rounds.map((round,r)=>'<section class="options-form"><h3>'+escape(round.name)+'</h3>'+
      round.matches.map((m,j)=>'<form data-heat="'+r+'-'+j+'"><h4>Enfrentamiento '+(j+1)+'</h4>'+
        m.teamIds.map((id,i)=>'<label class="scoring-field">'+escape(teams.get(id))+
          '<input class="name-input" type="number" aria-label="Posición de '+escape(teams.get(id))+'" min="1" max="'+m.teamIds.length+'" required value="'+(m.places?.[i]||'')+'" '+
          (movable || options.assigned?.includes(m.id) && !m.places?'':'disabled')+'></label>').join('')+
        (movable || options.assigned?.includes(m.id) && !m.places?'<button class="menu-item">Guardar posiciones</button>':'')+'</form>').join('')+'</section>').join('');
    area.innerHTML=columns || '<p>Añade al menos dos equipos.</p>';
    const last=t.rounds.at(-1);
    if(movable && last && t.rounds.length<config(t.ffa).rounds && last.matches.every(m=>m.places) && qualified(t,last).length>=2) {
      const button=document.createElement('button');button.className='primary';button.textContent='Generar siguiente ronda';
      button.onclick=()=>{advance(t);options.save();options.onUpdate?.();};area.append(button);
    }
    area.onsubmit=async event=>{
      event.preventDefault();
      const form=event.target,[r,j]=form.dataset.heat.split('-').map(Number),m=t.rounds[r].matches[j];
      const places=[...form.querySelectorAll('input')].map(e=>Number(e.value));
      if(!validPlaces(places,m.teamIds.length))return options.toast('Revisa las posiciones. Tras un empate en primer lugar entre dos equipos, la siguiente posición es tercera.');
      if(!movable)return options.onPlacements?.(m.id,places);
      if(t.rounds[r+1]) {
        const draft=structuredClone(t); setPlaces(draft,r,j,places);
        if(draft.rounds.length<t.rounds.length) {
          if(!confirm('El cambio modifica los clasificados y retirará las rondas posteriores. ¿Continuar?'))return;
          try { await TournamentLibrary.checkpoint(t); } catch { return options.toast('No se pudo conservar una copia previa.'); }
        }
      }
      setPlaces(t,r,j,places);options.save();options.onUpdate?.();
    };
  }
  const api={config,validPlaces,records,advance,prepare,setPlaces,standings,render};
  if(typeof module==='object' && module.exports)module.exports=api;
  globalThis.FreeForAll=api;
})();

(()=>{const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];let sharedTournament=null,simulation=null,bracketAnimation=null;
let tournaments=[],activeId=null,currentPage='bracket',pendingDeleteId=null,trackingTimer=null,selectedMatch=null,activeBattleLogPolls=new Set(),selectedStandingsTeamId=null,selectedRecentPlayerTag='',editingTeamId=null,storageWarning='',storageSyncTimer=null;const home=$('#home'),newScreen=$('#new-screen'),tournament=$('#tournament'),menu=$('#menu');let backgroundUrl=null;const proPlayerPool=['Lxffy','Diegogamer','RBM','Killer','Snoiy','Doin','Memen','Kapi','Prozy','Portox','Wesley','Paolo','CaueBR','Mohtep','Jubileu','AlchemicalX','Sitetampo','Sizuku','Batman','Mameshi','Milkreo','Moya','Tensai','Relyh','Angelboy','Guesti','Ricky','Symantec','Lukii','BosS','Canaan','Joker','Maru','Maury','DaaNTz','MeOw','Jus','Filippo','Dorian'];const testModes=[{name:'Atrapagemas',icon:'48000000.png'},{name:'Balon Brawl',icon:'48000005.png'},{name:'Caza',icon:'48000003.png'},{name:'Atraco',icon:'48000002.png'},{name:'Zona restringida',icon:'48000017.png'},{name:'Noqueo',icon:'48000020.png'},];let portraitFilesPromise=null,portraitFileIndex=null,testResult=null;function applyBackground(blob){if(backgroundUrl)URL.revokeObjectURL(backgroundUrl);backgroundUrl=URL.createObjectURL(blob);const layer=$('#background-media-layer');layer.replaceChildren();const media=blob.type.startsWith('video/')?document.createElement('video'):document.createElement('img');media.src=backgroundUrl;if(media.tagName==='VIDEO'){media.autoplay=true;media.muted=true;media.loop=true;media.playsInline=true}layer.append(media)}function openMediaDatabase(){return new Promise((resolve,reject)=>{const request=indexedDB.open('bracket-brawl-media',1);request.onupgradeneeded=()=>request.result.createObjectStore('assets');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}async function saveBackground(blob){const db=await openMediaDatabase();await new Promise((resolve,reject)=>{const tx=db.transaction('assets','readwrite');tx.objectStore('assets').put(blob,'background');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close()}async function restoreBackground(){try{const db=await openMediaDatabase(),blob=await new Promise((resolve,reject)=>{const request=db.transaction('assets').objectStore('assets').get('background');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});db.close();if(blob)applyBackground(blob)}catch(error){}}const TOURNAMENTS_INDEX_KEY='bracket-brawl-index',TOURNAMENT_KEY_PREFIX='bracket-brawl-tournament:',LEGACY_TOURNAMENTS_KEY='bracket-brawl-tournaments',CONFLICT_KEY_PREFIX='bracket-brawl-conflict:';const notifiedMessages=new Set();const {newId,normalizeString,normalizeTournament,pruneBattles}=TournamentData;function readStored(key){let raw=null;try{raw=localStorage.getItem(key)}catch(error){return {state:'error'}}if(raw===null)return {state:'missing'};try{return {state:'ok',value:JSON.parse(raw)}}catch(error){return {state:'corrupt',raw}}}function writeStored(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch(error){return false}}function backupConflict(label,raw){try{localStorage.setItem(`${CONFLICT_KEY_PREFIX}${label}:${Date.now()}`,raw)}catch(error){}}function notifyOnce(key,message){if(notifiedMessages.has(key))return;notifiedMessages.add(key);toast(message)}function loadTournaments(){storageWarning='';const indexStored=readStored(TOURNAMENTS_INDEX_KEY),legacyStored=readStored(LEGACY_TOURNAMENTS_KEY);let ids=null;if(indexStored.state==='corrupt'){backupConflict('index',indexStored.raw);storageWarning='El índice de torneos estaba dañado; se guardó una copia y se intentará recuperar el estado anterior.'}if(indexStored.state==='ok'&&Array.isArray(indexStored.value))ids=indexStored.value.filter(id=>typeof id==='string');if(ids===null){ids=[];if(legacyStored.state==='ok'&&Array.isArray(legacyStored.value)){for(const raw of legacyStored.value){const tournament=normalizeTournament(raw);if(!tournament||ids.includes(tournament.id))continue;if(!writeStored(TOURNAMENT_KEY_PREFIX+tournament.id,tournament)){storageWarning='No se pudieron migrar todos los torneos porque el almacenamiento está lleno. Los datos originales no se han borrado.';break}ids.push(tournament.id)}}else if(legacyStored.state==='corrupt'){backupConflict('legacy',legacyStored.raw);storageWarning='Los torneos guardados no se pudieron leer; se conservó una copia de seguridad en este navegador.'}if(ids.length&&!storageWarning)writeStored(TOURNAMENTS_INDEX_KEY,ids)}const list=[];for(const id of ids){const stored=readStored(TOURNAMENT_KEY_PREFIX+id);if(stored.state==='missing')continue;if(stored.state!=='ok'){backupConflict(id,stored.raw);storageWarning='Un torneo guardado no se pudo leer; se conservó una copia de seguridad en este navegador.';continue}let tournament;try{tournament=normalizeTournament(stored.value)}catch{backupConflict(id,JSON.stringify(stored.value));storageWarning='Se ha conservado una copia de un torneo dañado.';continue}if(tournament){TournamentBracket.updateRecords(tournament);list.push(tournament)}else storageWarning='Un torneo guardado tenía un formato inválido y se ha omitido.'}return list}function save(tournament){if(tournament&&tournament===sharedTournament)return sessions.save(tournament);if(!tournament||!tournament.id)return false;const key=TOURNAMENT_KEY_PREFIX+tournament.id,stored=readStored(key);if(stored.state==='ok'&&stored.value&&Number.isFinite(stored.value.rev)&&stored.value.rev>tournament.rev){backupConflict(tournament.id,JSON.stringify(tournament));notifyOnce('conflict:'+tournament.id,`Otra pestaña modificó «${tournament.name}». Se conservó una copia de tus cambios.`);scheduleStorageSync();return false}tournament.rev=(Number.isFinite(tournament.rev)?tournament.rev:0)+1;if(!writeStored(key,tournament)){tournament.rev--;storageWarning='No se pudo guardar «'+tournament.name+'»: el almacenamiento del navegador está lleno.';toast('No se pudo guardar: almacenamiento lleno');return false}const index=readStored(TOURNAMENTS_INDEX_KEY);const indexed=index.state==='ok' && index.value?.includes(tournament.id) || writeStored(TOURNAMENTS_INDEX_KEY,[...new Set([tournament.id,...(Array.isArray(index.value)?index.value:tournaments.map(item=>item.id))])]);if(!indexed)storageWarning='No se pudo actualizar el índice de torneos en este navegador.';return indexed}function deleteTournament(id){
  const remaining=tournaments.filter(item=>item.id!==id);
  if (!writeStored(TOURNAMENTS_INDEX_KEY,remaining.map(item=>item.id))) return false;
  tournaments=remaining;
  try { localStorage.removeItem(TOURNAMENT_KEY_PREFIX+id); } catch { /* The unindexed record remains recoverable. */ }
  return true;
}
function syncFromStorage(){tournaments=loadTournaments();if(sharedTournament||isSimulating())return;if(activeId&&!tournaments.some(item=>item.id===activeId)){activeId=null;if(trackingTimer)clearInterval(trackingTimer);show('home');renderHome();return}if(activeId&&currentPage!=='home'){const current=active();if(!current){activeId=null;show('home');renderHome();return}$('#active-name').textContent=current.name;if(selectedMatch&&!current.rounds?.[selectedMatch.roundIndex]?.matches?.[selectedMatch.matchIndex])closeMatchDetails();renderPage(currentPage)}else renderHome()}function scheduleStorageSync(){if(storageSyncTimer)return;storageSyncTimer=setTimeout(()=>{storageSyncTimer=null;syncFromStorage()},150)}function trapModalFocus(modal,event){if(event.key!=='Tab')return;const focusable=[...modal.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(node=>node.offsetParent!==null);if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}async function mapLimit(items,limit,task){const results=new Array(items.length);let next=0;const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length){const index=next++;results[index]=await task(items[index],index)}});await Promise.all(workers);return results}function escapeHtml(value){return String(value===undefined||value===null?'':value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function askDeleteTournament(id){const t=tournaments.find(item=>item.id===id);if(!t)return;pendingDeleteId=id;$('#delete-message').textContent=`Se moverá «${t.name}» a la papelera con sus equipos y resultados.`;$('#delete-modal').classList.remove('hidden');$('#confirm-delete').focus()}function closeDeleteModal(){pendingDeleteId=null;$('#delete-modal').classList.add('hidden')}async function confirmDeleteTournament(){
  const target=tournaments.find(item=>item.id===pendingDeleteId);
  if(!target)return;
  try {
    await sessions.ensureClosed(target.id);
    await TournamentLibrary.checkpoint(target,'trash');
    if (!deleteTournament(target.id)) throw new Error('No se pudo actualizar la colección.');
    closeDeleteModal(); renderHome(); toast('Torneo en la papelera');
  } catch(error) { toast(error.message); }
}
function renderHome(){const list=$('#tournament-list');$('#tournament-count').textContent=`${tournaments.length} ${tournaments.length===1?'torneo':'torneos'}`;list.innerHTML=(storageWarning?'<div class="empty-card" role="alert">⚠ '+escapeHtml(storageWarning)+'</div>':'')+(tournaments.length?tournaments.map(t=>`<article class="tournament-card"><div><h3>${escapeHtml(t.name)}</h3><p>Creado el ${new Date(t.createdAt).toLocaleDateString('es-ES',{day:'numeric',month:'long',year:'numeric'})}</p></div><div class="card-meta"><span class="pill">${t.teams?.length||0} equipos</span><button class="delete-card" type="button" data-delete="${escapeHtml(t.id)}" aria-label="Eliminar ${escapeHtml(t.name)}" title="Eliminar torneo">🗑</button><button class="open-card" data-open="${escapeHtml(t.id)}" aria-label="Abrir ${escapeHtml(t.name)}">↗</button></div></article>`).join(''): `<div class="empty-card">Aún no hay torneos. Crea el primero y prepárate para la acción.</div>`);$$('[data-open]').forEach(b=>b.onclick=()=>{if(!sessions.openTournament(b.dataset.open))openTournament(b.dataset.open)})}function show(section){home.classList.toggle('hidden',section!=='home');$('#simulation-screen').classList.toggle('hidden',section!=='simulation');newScreen.classList.toggle('hidden',section!=='new');tournament.classList.toggle('hidden',section!=='tournament')}function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2100)}function active(){if(sharedTournament)return sharedTournament;return tournaments.find(t=>t.id===activeId)}document.addEventListener('click',e=>{const del=e.target.closest('[data-delete]');if(del){e.preventDefault();e.stopPropagation();askDeleteTournament(del.dataset.delete);return}const launch=e.target.closest('#new-button');if(!launch)return;e.preventDefault();location.hash='nuevo-torneo';show('new');requestAnimationFrame(()=>document.getElementById('tournament-name').focus())});$('#confirm-delete').onclick=confirmDeleteTournament;$('#cancel-delete').onclick=closeDeleteModal;$('#close-delete-modal').onclick=closeDeleteModal;$('#delete-modal').onclick=e=>{if(e.target.hasAttribute('data-close-delete'))closeDeleteModal()};$('#back-home').onclick=()=>{history.replaceState(null,'',location.pathname+location.search);show('home')};$('#team-form').onsubmit=async event=>{
  event.preventDefault();
  const t=active(), name=$('#team-name').value.trim(), teamId=editingTeamId;
  const submit=event.currentTarget.querySelector('[type=submit]');
  if(submit.disabled)return;
  if(!canEditTournament())return;
  if(!teamId&&(!canRebuildBracket(t)||t.teams.length>=512)){toast('No se pueden añadir más equipos a este torneo');return}
  if(!name){toast('Escribe el nombre del equipo');$('#team-name').focus();return}
  const fields=$$('.player-tag-input').map(input=>({
    input, tag:input.value, nameInput:playerNameInput(input), name:playerNameInput(input).value
  }));
  const originalTeam=teamId?t.teams.find(team=>team.id===teamId):null;
  submit.disabled=true;
  try{
    const roster=await Promise.all(fields.map(async (field,index)=>{
      const tag=normalizedPlayerTag(field.tag);
      const originalTag=originalTeam?.playerTags?.[index];
      const savedName=originalTeam?.players?.[index];
      const profile=tag&&tag===normalizedPlayerTag(originalTag)
        ? {tag:'#'+tag,name:field.input.dataset.playerName||originalTeam.playerApiNames?.[index]||''}
        : field.tag.trim()?await validatePlayerTag(field.input):null;
      return {
        name:field.name.trim()||profile?.name||(profile?.tag?savedName:'')||'',
        tag:profile?.tag||'',
        apiName:profile?.name||''
      };
    }));
    if(active()!==t||editingTeamId!==teamId||$('#team-modal').classList.contains('hidden')||
      fields.some(field=>field.input.value!==field.tag||field.nameInput.value!==field.name)){
      throw new Error('El equipo cambió mientras se comprobaban los tags. Vuelve a guardar.');
    }
    const players=roster.filter(player=>player.name);
    const tags=players.map(player=>player.tag).filter(Boolean);
    if(new Set(tags).size!==tags.length||tags.some(tag=>registeredTag(t,normalizedPlayerTag(tag),teamId)))throw new Error('Hay jugadores duplicados.');
    const data={name,players:players.map(player=>player.name),playerTags:players.map(player=>player.tag),playerApiNames:players.map(player=>player.apiName)};
    if(teamId){
      const team=t.teams.find(item=>item.id===teamId);
      if(!team)throw new Error('No se encontró el equipo que quieres editar.');
      Object.assign(team,data);
    }else{
      t.teams.push(createTeam(data));
      if(canRebuildBracket(t))TournamentBracket.prepareRounds(t);
    }
    save(t);
    closeTeamModal();
    renderPage(currentPage);
    toast(teamId?'Cambios guardados':'Equipo añadido');
  }catch(error){toast(error.message)}
  finally{submit.disabled=false}
};
$('#close-match-modal').onclick=closeMatchDetails;$('#match-detail-modal').onclick=e=>{if(e.target.hasAttribute('data-close-match'))closeMatchDetails()};$('#close-team-modal').onclick=closeTeamModal;$('#team-modal').onclick=e=>{if(e.target.hasAttribute('data-close-team'))closeTeamModal()};$('#new-form').onsubmit=e=>{e.preventDefault();const name=$('#tournament-name').value.trim();if(!name)return;const t={id:newId(),name,createdAt:new Date().toISOString(),teams:[],rounds:[],apiBattles:[],rev:0};tournaments.unshift(t);save(t);$('#tournament-name').value='';openTournament(t.id)};
const polls=new Map();
async function pollTrackedPlayers(t){
  if(isSimulating()||sessions.working||(t===sharedTournament&&!canEditTournament())||!t?.trackingEnabled||document.hidden||!navigator.onLine||activeId!==t.id||activeBattleLogPolls.has(t.id))return;
  const matches=t.rounds.flatMap((round,index)=>TournamentBracket.roundLocked(t,index)?[]:round.matches)
    .filter(match=>match.apiStartedAt&&!match.winnerId&&!match.draw&&!match.bye);
  const tags=[...new Set(matches.flatMap(match=>match.apiRosters?.flatMap(group=>group.split(','))||
    match.teamIds.flatMap(id=>t.teams.find(team=>team.id===id)?.playerTags||[])).map(normalizedPlayerTag).filter(Boolean))];
  const state=polls.get(t.id)||{at:0,offset:0};
  if(!tags.length||Date.now()-state.at<30000)return;
  const batch=[...tags.slice(state.offset),...tags.slice(0,state.offset)].slice(0,12);
  polls.set(t.id,{at:Date.now(),offset:(state.offset+batch.length)%tags.length});
  activeBattleLogPolls.add(t.id);
  try{
    const outcomes=await mapLimit(batch,3,async tag=>{
      try{return {tag,battles:await BrawlStarsData.loadPlayerBattleLog(tag)}}
      catch(error){return {error}}
    });
    if(isSimulating()||active()!==t||sessions.working)return;
    const since=BrawlStarsData.battleTime(t.startedAt);
    const fresh=outcomes.flatMap(item=>(item.battles||[]).filter(battle=>BrawlStarsData.battleTime(battle.battleTime)>=since)
      .map(battle=>({...battle,playerTag:'#'+item.tag})));
    const battles=pruneBattles([...(t.apiBattles||[]),...fresh]);
    const error=outcomes.find(item=>item.error)?.error.message||null;
    if(JSON.stringify(t.apiBattles||[])===JSON.stringify(battles)&&t.trackingError===error)return;
    t.apiBattles=battles;
    t.trackingError=error;
    save(t);
    if(currentPage==='recent'||(currentPage==='standings'&&selectedRecentPlayerTag))renderPage(currentPage);
    if(selectedMatch&&!$('#match-detail-content').contains(document.activeElement))renderMatchDetails(t);
  }finally{activeBattleLogPolls.delete(t.id)}
}
function startTracking(t){
  clearInterval(trackingTimer);
  if(!t.trackingEnabled||(t===sharedTournament&&!canEditTournament()))return;
  void pollTrackedPlayers(t);
  trackingTimer=setInterval(()=>{if(activeId===t.id)void pollTrackedPlayers(active())},75000);
}
function resumeTracking(){const t=active();if(t&&!document.hidden&&navigator.onLine){polls.delete(t.id);void pollTrackedPlayers(t)}}
window.addEventListener('online',resumeTracking);
document.addEventListener('visibilitychange',resumeTracking);
function beginTracking(){
  const t=active();
  if(!canEditTournament())return;
  if(t.teams.length<2){toast('Añade al menos dos equipos antes de iniciar');return}
  t.startedAt||=new Date().toISOString();
  t.trackingEnabled=true;
  save(t);
  renderPage('bracket');
  startTracking(t);
  toast('Torneo iniciado. Abre un cruce y empieza su seguimiento.');
}
function openTournament(id){$('#pending-changes').classList.toggle('hidden',!sharedTournament || !sessions.room?.queueSubject);bracketZoom=null;if(!sharedTournament){$$('[data-page]').forEach(button=>button.classList.remove('hidden'));$('#manage-sessions').classList.remove('hidden');$('#manage-sessions').textContent='Códigos de árbitro'}polls.clear();selectedStandingsTeamId=null;selectedRecentPlayerTag='';activeId=id;if(trackingTimer)clearInterval(trackingTimer);$('#active-name').textContent=active().name;show('tournament');menu.classList.add('hidden');$$('.tab').forEach(x=>x.classList.toggle('active',x.dataset.view==='bracket'));renderPage('bracket');startTracking(active())}function sampleRandom(items,count){return TournamentBracket.shuffled(items).slice(0,count)}function stripAccents(value){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'')}function createTestResult(files){const mode=testModes[Math.floor(Math.random()*testModes.length)];return{players:sampleRandom(proPlayerPool,6),portraits:sampleRandom(files,6),mode:stripAccents(mode.name),modeIcon:mode.icon,crownIndex:Math.floor(Math.random()*6),score:Math.random()<.5?[2,0]:[1,2]}}function fitResultLabels(root) {
  for (const label of root.querySelectorAll('.result-player-name, .result-mode-name')) {
    const text = label.firstElementChild;
    const style = getComputedStyle(label);
    const width = Math.floor(label.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    const height = label.clientHeight;
    if (!text || width <= 0 || !height) continue;
    const mode = label.classList.contains('result-mode-name');
    let min = 1;
    let max = height * (mode ? .85 : .92);
    for (let step = 0; step < 9; step++) {
      const size = (min + max) / 2;
      label.style.fontSize = size + 'px';
      if (text.scrollWidth <= (mode ? text.clientWidth : width) && text.offsetHeight <= height - 1) min = size;
      else max = size;
    }
    label.style.fontSize = min + 'px';
  }
}

function refreshResultLabels(root) {
  fitResultLabels(root);
  document.fonts?.ready.then(() => {
    if (root.isConnected) fitResultLabels(root);
  });
}

// Each entry describes an opaque square within a portrait sampled at 64px.
const portraitCrops = Object.freeze({
  "Portrait_8-Bit.png": [64,53,53,2,0],
  "Portrait_Alli.png": [64,41,35,7,6],
  "Portrait_Amber.png": [64,46,41,1,0],
  "Portrait_Angelo.png": [64,43,38,10,0],
  "Portrait_Barley.png": [64,50,35,2,8],
  "Portrait_Bea.png": [64,56,55,0,0],
  "Portrait_Belle.png": [64,46,43,3,0],
  "Portrait_Berry.png": [64,40,39,3,0],
  "Portrait_Bibi.png": [64,46,46,1,0],
  "Portrait_Bo.png": [64,52,45,0,3],
  "Portrait_Bolt.png": [64,43,31,0,6],
  "Portrait_Bonnie.png": [64,45,39,5,4],
  "Portrait_Brock (1).png": [64,41,38,10,0],
  "Portrait_Bull.png": [64,46,44,0,1],
  "Portrait_Buster.png": [64,46,46,5,0],
  "Portrait_Buzz.png": [64,46,41,1,5],
  "Portrait_Byron.png": [64,64,61,0,2],
  "Portrait_Carl.png": [64,52,48,0,0],
  "Portrait_Charlie.png": [64,40,35,4,0],
  "Portrait_Chuck.png": [64,40,34,0,3],
  "Portrait_Clancy.png": [64,40,34,3,3],
  "Portrait_Colette.png": [64,46,45,1,1],
  "Portrait_Colt.png": [64,58,48,0,3],
  "Portrait_Cordelius.png": [64,40,39,3,1],
  "Portrait_Cosmo.png": [64,40,25,19,2],
  "Portrait_Crow.png": [64,58,47,0,7],
  "Portrait_Damian.png": [64,43,35,0,6],
  "Portrait_Doug.png": [64,40,38,2,2],
  "Portrait_Draco.png": [64,40,40,3,0],
  "Portrait_Dynamike.png": [64,48,39,0,6],
  "Portrait_Edgar.png": [64,64,61,0,1],
  "Portrait_El_Primo.png": [64,55,51,0,2],
  "Portrait_Emz.png": [64,50,49,3,0],
  "Portrait_Eve.png": [64,46,42,7,2],
  "Portrait_Fang.png": [64,46,41,0,0],
  "Portrait_Finx.png": [64,43,26,18,11],
  "Portrait_Frank.png": [64,48,44,0,2],
  "Portrait_Gale.png": [64,54,54,2,0],
  "Portrait_Gene.png": [64,55,43,10,0],
  "Portrait_Gigi.png": [64,43,32,4,5],
  "Portrait_Glowy.png": [64,43,40,3,2],
  "Portrait_Gray.png": [64,43,43,5,0],
  "Portrait_Griff.png": [64,46,46,4,0],
  "Portrait_Grom.png": [64,46,43,0,3],
  "Portrait_Gus.png": [64,43,43,6,0],
  "Portrait_Hank.png": [64,40,37,2,3],
  "Portrait_Jacky.png": [64,48,48,2,0],
  "Portrait_Janet.png": [64,51,44,11,3],
  "Portrait_Jessie.png": [64,46,46,6,0],
  "Portrait_Juju.png": [64,40,40,5,0],
  "Portrait_Kenji.png": [64,40,35,0,4],
  "Portrait_Kit.png": [64,40,35,13,3],
  "Portrait_Larry&Lawrie.png": [64,43,29,16,14],
  "Portrait_Leon.png": [64,56,50,0,2],
  "Portrait_Lily.png": [64,44,44,2,0],
  "Portrait_Lola.png": [64,46,46,6,0],
  "Portrait_Lou.png": [64,46,42,0,2],
  "Portrait_Lumi.png": [64,43,36,7,2],
  "Portrait_Maisie.png": [64,40,36,0,2],
  "Portrait_Mandy.png": [64,46,46,6,0],
  "Portrait_Max.png": [64,56,48,0,0],
  "Portrait_Meeple.png": [64,41,41,7,0],
  "Portrait_Meg.png": [64,46,46,1,0],
  "Portrait_Melodie.png": [64,41,41,5,0],
  "Portrait_Mico.png": [64,40,39,4,1],
  "Portrait_Mina.png": [64,43,32,0,5],
  "Portrait_Moe.png": [64,46,34,15,12],
  "Portrait_Mortis.png": [64,46,39,0,2],
  "Portrait_Mr-P.png": [64,48,48,4,0],
  "Portrait_Najia.png": [64,41,36,0,2],
  "Portrait_Nani.png": [64,55,51,0,4],
  "Portrait_Nita.png": [64,51,49,3,0],
  "Portrait_NORI.png": [64,43,28,3,7],
  "Portrait_Ollie.png": [64,40,35,13,0],
  "Portrait_Pam.png": [64,46,42,0,2],
  "Portrait_Pearl.png": [64,37,36,3,1],
  "Portrait_Penny.png": [64,43,42,11,0],
  "Portrait_Pierce.png": [64,43,35,6,7],
  "Portrait_Piper.png": [64,55,49,0,2],
  "Portrait_Poco.png": [64,47,43,0,2],
  "Portrait_Rico.png": [64,54,39,7,12],
  "Portrait_Rosa.png": [64,46,46,8,0],
  "Portrait_RT.png": [64,49,49,2,0],
  "Portrait_Ruff.png": [64,46,46,2,0],
  "Portrait_Sam.png": [64,43,40,0,1],
  "Portrait_Sandy.png": [64,47,41,0,4],
  "Portrait_Shade.png": [64,40,34,7,3],
  "Portrait_Shelly.png": [64,43,38,8,2],
  "Portrait_Sirius.png": [64,41,40,0,0],
  "Portrait_Spike.png": [64,50,42,4,8],
  "Portrait_Sprout.png": [64,47,35,10,8],
  "Portrait_Squeak.png": [64,46,39,1,7],
  "Portrait_StarrNova.png": [64,43,37,4,4],
  "Portrait_Stu.png": [64,46,46,2,0],
  "Portrait_Surge.png": [64,46,46,1,0],
  "Portrait_Tara.png": [64,58,48,0,0],
  "Portrait_Tick.png": [64,53,43,1,10],
  "Portrait_Trunk.png": [64,41,35,12,0],
  "Portrait_Vince.png": [64,43,41,2,0],
  "Portrait_Wendy.png": [64,51,24,12,13],
  "Portrait_Willow.png": [64,47,46,7,0],
  "Portrait_Ziggy.png": [64,43,35,5,2]
});

function resultPortrait(file, alt) {
  if (!file) return '<span class="recent-brawler-fallback" aria-label="Retrato no disponible">?</span>';
  const crop = portraitCrops[file];
  let style = '';
  if (crop) {
    const [width, height, side, left, top] = crop;
    const inset = .75;
    const cropSide = side - 2 * inset;
    const percent = value => (100 * value / cropSide).toFixed(2) + '%';
    style = ` style="--portrait-width:${percent(width)};--portrait-height:${percent(height)};--portrait-left:${percent(-left - inset)};--portrait-top:${percent(-top - inset)}"`;
  }
  return `<span class="result-portrait-frame"><img class="result-brawler-portrait"${style} src="./assets/brawlers/${encodeURIComponent(file)}" alt="${escapeHtml(alt)}"></span>`;
}

function renderMatchOutcome(winner, score, scoreLabel = '') {
  const hasWinner = winner === 0 || winner === 1;
  const teamMarks = hasWinner ? ['is-left', 'is-right'].map((side, index) => {
    const won = winner === index;
    return `<div class="result-team-outcome ${side} ${won ? 'team-winner' : 'team-loser'}"><span class="result-outcome-label">${won ? 'GANADOR' : 'PERDEDOR'}</span></div>`;
  }).join('') : '';
  if (!score) return teamMarks;
  return teamMarks + `<div class="result-match-score"><span>${score[0]} – ${score[1]}</span>${scoreLabel ? `<small>${scoreLabel}</small>` : ''}</div>`;
}

function recordedSeriesScore(tournament, battle, rosters) {
  const key = BrawlStarsData.battleKey(battle);
  if (!key) return null;
  const match = (tournament.rounds || []).flatMap(round => round.matches)
    .find(item => (item.apiGames || []).some(game => game.key === key));
  if (!match?.scores || match.scores.length !== 2 ||
      !match.scores.every(value => Number.isSafeInteger(value) && value >= 0)) return null;
  const registered = match.apiRosters || match.teamIds.map(id => {
    const team = tournament.teams?.find(item => item.id === id);
    return BrawlStarsData.roster((team?.playerTags || []).map(tag => ({ tag })));
  });
  const left = registered.indexOf(rosters[0]);
  const right = registered.indexOf(rosters[1]);
  return left >= 0 && right >= 0 && left !== right ? [match.scores[left], match.scores[right]] : null;
}

function renderBattleOutcome(tournament, battle, participants) {
  if (battle.teams?.length !== 2 || !battle.teams.every(team => team.length === 3)) return '';
  const groups = [participants.slice(0, 3), participants.slice(3, 6)];
  const rosters = groups.map(BrawlStarsData.roster);
  const apiRosters = battle.teams.map(BrawlStarsData.roster);
  if (rosters.some(roster => !roster || !apiRosters.includes(roster)) || rosters[0] === rosters[1]) return '';
  const results = new Set();
  for (const report of BrawlStarsData.battleReports(battle)) {
    const tag = normalizedPlayerTag(report.tag);
    const side = rosters.findIndex(roster => roster.split(',').includes(tag));
    if (side < 0) continue;
    if (report.result === 'victory') results.add(side);
    else if (report.result === 'defeat') results.add(1 - side);
    else if (report.result === 'draw') results.add('draw');
  }
  const outcome = results.size === 1 ? [...results][0] : null;
  const apiOrder = rosters.map(roster => apiRosters.indexOf(roster));
  const orderScores = scores => apiOrder.map(index => scores[index]);
  if (battle.series) {
    return renderMatchOutcome(outcome, orderScores(battle.series.scores), 'BO' + battle.series.bestOf);
  }
  const savedScore = recordedSeriesScore(tournament, battle, rosters);
  const bestOf = tournament.scoring?.bestOf;
  if (savedScore && [3, 5].includes(bestOf)) return renderMatchOutcome(outcome, savedScore, 'BO' + bestOf);
  if (/^brawlball(?:5v5)?$/i.test(battle.mode || '') && battle.goals) {
    return renderMatchOutcome(outcome, orderScores(battle.goals), 'GOLES');
  }
  return renderMatchOutcome(outcome, savedScore, 'SERIE');
}

function renderTestResult(root){root.innerHTML='<div class="result-error">Preparando la plantilla…</div>';if(!portraitFilesPromise)portraitFilesPromise=fetch('./assets/brawlers.json').then(response=>{if(!response.ok)throw new Error('No se pudo cargar la lista de brawlers.');return response.json()});portraitFilesPromise.then(files=>{portraitFileIndex=files;if(!testResult)testResult=createTestResult(files);if(!root.isConnected||currentPage!=='test-result')return;const avatarPositions=[5.62,18.70,32.37,57.86,71.63,85.00],namePositions=[4.42,17.47,31.14,56.63,70.40,83.82],avatars=testResult.portraits.map((file,index)=>'<div class="result-avatar" style="left:'+avatarPositions[index]+'%">'+resultPortrait(file, 'Retrato de brawler '+(index+1))+(index===testResult.crownIndex?'<img class="result-crown" src="./assets/corona-estelar.png" alt="Jugador estelar">':'')+'</div>').join(''),names=testResult.players.map((name,index)=>{const cleanName=stripAccents(name);return'<div class="result-player-name" style="left:'+namePositions[index]+'%" title="'+escapeHtml(cleanName)+'"><span>'+escapeHtml(cleanName)+'</span></div>'}).join('');root.innerHTML='<div class="test-result-page"><div class="view-heading"><div><div class="eyebrow">BRACKET BRAWL</div><h1>Resultado de prueba</h1><p>Enfrentamiento aleatorio con jugadores profesionales, retratos y modo de juego.</p></div></div><div class="test-result-stage"><img class="test-result-template" src="./assets/resultado-plantilla.jpeg" alt="Plantilla de resultado de torneo"><div class="test-result-overlay">'+avatars+names+'<div class="result-mode-card" aria-hidden="true"></div><img class="result-mode-logo" src="./assets/modes/'+testResult.modeIcon+'" alt="Logo del modo '+escapeHtml(testResult.mode)+'"><div class="result-mode-name"><span>'+escapeHtml(testResult.mode)+'</span></div>'+renderMatchOutcome(testResult.score[0]>testResult.score[1]?0:1,testResult.score)+'</div></div><div class="result-controls"><button class="primary result-shuffle" id="shuffle-result" type="button">Barajar</button></div><p class="result-note">Pulsa Barajar para sortear otro resultado completo.</p></div>';refreshResultLabels(root);root.querySelector('#shuffle-result').addEventListener('click',()=>{testResult=createTestResult(files);renderTestResult(root)})}).catch(error=>{if(root.isConnected&&currentPage==='test-result')root.innerHTML='<div class="result-error">No se pudieron cargar los assets del resultado. '+escapeHtml(error.message)+'</div>'})}const playerProfileIconCache=new Map();let playerSearchRequestId=0;function normalizedPlayerTag(value){try{return BrawlStarsData.cleanTag(value)}catch{return ''}}function renderStandingsPlayerAvatar(member) {
  const tag = normalizedPlayerTag(member.tag);
  const initials = Array.from(member.name.trim())[0] || '•';
  return `<span class="standings-player-avatar" data-player-avatar="${tag}" aria-hidden="true">${escapeHtml(initials)}</span>`;
}

async function loadStandingsPlayerAvatars(root) {
  const nodes = root.querySelectorAll('.standings-team-detail [data-player-avatar]');
  await Promise.all(Array.from(nodes, async node => {
    const tag = node.dataset.playerAvatar;
    if (!tag) return;
    let id = playerProfileIconCache.get(tag);
    if (!id) {
      try {
        const profile = await BrawlStarsData.loadPlayer('#' + tag);
        id = profile.icon?.id;
        if (!Number.isSafeInteger(id) || id <= 0) return;
        playerProfileIconCache.set(tag, id);
      } catch { return; }
    }
    if (!node.isConnected) return;
    const image = new Image();
    image.alt = '';
    image.onload = () => node.replaceChildren(image);
    image.src = 'https://cdn.brawlify.com/profile-icons/regular/' + id + '.png';
  }));
}
function closeStandingsTeam(root){selectedStandingsTeamId=null;selectedRecentPlayerTag='';if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){renderPage('standings');return}const detail=root.querySelector('.standings-team-detail');if(!detail){renderPage('standings');return}detail.classList.add('standings-team-closing');detail.addEventListener('animationend',()=>{if(currentPage==='standings'&&!selectedStandingsTeamId)renderPage('standings')},{once:true})}function recordMarks(count,letter,kind){const total=Math.max(0,Math.min(32,Math.floor(Number(count)||0)));return total?`<span class="standing-record">${Array.from({length:total},()=>`<span class="record-mark ${kind}" aria-label="${letter}">${letter}</span>`).join('')}</span>`:'<span class="record-empty">—</span>'}function portraitForBrawler(name){if(!portraitFileIndex){if(!portraitFilesPromise)portraitFilesPromise=fetch('./assets/brawlers.json').then(response=>{if(!response.ok)throw new Error('No se pudo cargar la lista de brawlers.');return response.json()});portraitFilesPromise.then(files=>{portraitFileIndex=files;if(currentPage==='standings'&&selectedRecentPlayerTag)renderPage('standings')}).catch(()=>{});return''}if(!name)return'';const key=value=>stripAccents(String(value||'').replace(/^Portrait_/i,'').replace(/\.png$/i,'').replace(/\s+\(\d+\)$/,'')).toLowerCase().replace(/[^a-z0-9]/g,'');const value=key(name);const portraitKey=({colonelruffs:'ruff',ruffs:'ruff'})[value]||value;return portraitFileIndex.find(file=>key(file)===portraitKey)||''}
function renderPlayerRecentHistory(t,tag,playerName){const normalized=normalizedPlayerTag(tag),battles=(t.apiBattles||[]).filter(battle=>BrawlStarsData.battleReports(battle).some(report=>normalizedPlayerTag(report.tag)===normalized)).sort((a,b)=>String(b.battleTime||'').localeCompare(String(a.battleTime||''))).slice(0,3);if(!portraitFileIndex)portraitForBrawler('');const avatarPositions=[5.62,18.70,32.37,57.86,71.63,85.00],namePositions=[4.42,17.47,31.14,56.63,70.40,83.82],cards=battles.map((battle,index)=>{const participants=(battle.participants?.length?battle.participants:(battle.teams||[]).flatMap(team=>Array.isArray(team)?team:[])).slice(0,6),slots=Array.from({length:6},(_,i)=>{const player = participants[i];
const name = player?.name || 'Sin datos';
const brawler = player?.brawler || '';
const portrait = portraitForBrawler(brawler);
const star = player?.isStarPlayer || !!(battle.starPlayer?.tag &&
  normalizedPlayerTag(player?.tag) === normalizedPlayerTag(battle.starPlayer.tag));
return `<div class="result-avatar" style="left:${avatarPositions[i]}%">${resultPortrait(portrait, brawler)}
  ${star ? '<img class="result-crown" src="./assets/corona-estelar.png" alt="Jugador estelar">' : ''}</div>
  <div class="result-player-name" style="left:${namePositions[i]}%" title="${escapeHtml(name)}"><span>${escapeHtml(name)}</span></div>`;
}).join(''),modeNames={gemGrab:'Atrapagemas',brawlBall:'Balón Brawl',bounty:'Caza',heist:'Atraco',hotZone:'Zona restringida',knockout:'Noqueo',wipeout:'Caza estelar',basketBrawl:'Baloncesto Brawl',volleyBrawl:'Voleibrawl',duels:'Duelos',soloShowdown:'Supervivencia solo',duoShowdown:'Supervivencia duo',knockout5V5:'Noqueo 5 vs 5',wipeout5V5:'Caza 5 vs 5',gemGrab5V5:'Atrapagemas 5 vs 5',brawlBall5V5:'Balón Brawl 5 vs 5',soloRanked:'Clasificatoria individual',teamRanked:'Clasificatoria por equipos',ranked:'Clasificatoria'},rawMode=battle.mode||'Modo sin datos',mode=modeNames[rawMode]||rawMode,modeInfo=testModes.find(item=>stripAccents(item.name).toLowerCase()===stripAccents(mode).toLowerCase()),date=battle.battleTime||'Fecha no disponible',starName=battle.starPlayer?.name||participants.find(p=>p.isStarPlayer)?.name;return`<article class="player-recent-match"><div class="player-recent-match-head"><strong>PARTIDA ${index+1}</strong><span>${escapeHtml(date)}</span></div><div class="test-result-stage"><img class="test-result-template" src="./assets/resultado-plantilla.jpeg" alt="Plantilla de resultado de partida"><div class="test-result-overlay">${slots}<div class="result-mode-card" aria-hidden="true"></div>${modeInfo?`<img class="result-mode-logo" src="./assets/modes/${modeInfo.icon}" alt="">`:battle.modeId?`<img class="result-mode-logo" src="https://cdn.brawlify.com/game-modes/regular/${battle.modeId}.png" alt="">`:'<span class="result-mode-fallback" aria-hidden="true">✦</span>'}<div class="result-mode-name"><span>${escapeHtml(mode)}</span></div>${renderBattleOutcome(t,battle,participants)}</div></div><div class="player-recent-match-meta"><span>${escapeHtml(battle.map||'Mapa sin datos')}</span><span>${escapeHtml(battle.result||'Resultado no disponible')}</span>${battle.type?`<span>${escapeHtml(battle.type)}</span>`:''}${battle.trophyChange!==null&&battle.trophyChange!==undefined?`<span>${battle.trophyChange>0?'+':''}${battle.trophyChange} copas</span>`:''}<span>${starName?`Jugador estelar: ${escapeHtml(starName)}`:'Jugador estelar sin datos'}</span></div></article>`});return`<section class="player-recent-match-list"><h3>Partidas recientes · ${escapeHtml(playerName||tag)}</h3>${cards.length?cards.join(''):`<div class="empty-state"><strong>Sin partidas recientes guardadas</strong>Activa el seguimiento o consulta el historial por tag.</div>`}</section>`}function renderPlayerLookup(root){root.innerHTML='<div class="view-heading"><div><div class="eyebrow">BRAWL STARS</div><h1>Buscar jugador</h1><p>Introduce el tag para ver su perfil y sus tres últimas partidas.</p></div></div><form class="player-lookup-form" id="player-lookup-form"><input class="name-input" id="player-lookup-tag" maxlength="14" autocomplete="off" placeholder="#8PJRRG2C" aria-label="Tag del jugador" required><button class="primary" type="submit">Buscar jugador</button></form><div class="player-lookup-status" id="player-lookup-status" aria-live="polite"></div><div id="player-lookup-result"></div>';const form=root.querySelector('#player-lookup-form');form.addEventListener('submit',event=>{event.preventDefault();loadSearchedPlayer(root,form.querySelector('#player-lookup-tag').value)})}
function rankedName(...values) {
  for (const value of values) {
    if (typeof value === 'string' && /\p{L}/u.test(value.trim())) return value.trim();
    if (value && typeof value === 'object') {
      const name = rankedName(value.name, value.displayName, value.rankName, value.tierName, value.label);
      if (name) return name;
    }
  }
  return null;
}
function brawlSummary(title, stats) {
  if (!stats.games) return '';
  const rate = (wins, total) => total ? new Intl.NumberFormat('es', { style: 'percent', maximumFractionDigits: 1 }).format(wins / total) : 'Sin datos';
  const display = map => [...map].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([name, count]) => escapeHtml(name) + ' (' + count + ')').join(', ') || 'Sin datos';
  const brawlers = [...stats.brawlers].sort((a, b) => b[1].picks - a[1].picks).slice(0, 8)
    .map(([name, row]) => '<li>' + escapeHtml(name) + ' · ' + row.picks + ' usos · ' + rate(row.wins, row.known) + ' victorias</li>').join('');
  return '<details class="options-form"><summary>' + escapeHtml(title) + '</summary>' +
    '<p>Muestra de ' + stats.games + ' partidas. ' + stats.unknown + ' con resultado sin confirmar.</p>' +
    '<p>Victorias: ' + rate(stats.wins, stats.games - stats.unknown) + ' · ' + stats.wins + ' ganadas, ' +
    stats.losses + ' perdidas, ' + stats.draws + ' empatadas · Estelares registrados: ' + stats.stars + '</p>' +
    '<p>Modos: ' + display(stats.modes) + '</p><p>Mapas: ' + display(stats.maps) + '</p>' +
    (brawlers ? '<ul>' + brawlers + '</ul>' : '') + '</details>';
}
function tournamentBrawlSummaries(t, battles) {
  const valid = team => (team.playerTags || []).map(normalizedPlayerTag).filter(Boolean);
  return t.teams.map(team => {
    const tags = valid(team);
    const lines = tags.map(tag => {
      const index = team.playerTags.findIndex(value => normalizedPlayerTag(value) === tag);
      return brawlSummary(team.players?.[index] || '#' + tag, BrawlStarsData.summarizeBattles(battles,[tag]));
    }).join('');
    return brawlSummary(team.name + ' · equipo completo', BrawlStarsData.summarizeBattles(battles,tags,true)) + lines;
  }).join('');
}
async function loadSearchedPlayer(root,rawTag){const requestId=++playerSearchRequestId,status=root.querySelector('#player-lookup-status'),result=root.querySelector('#player-lookup-result');status.className='player-lookup-status checking';status.textContent='Consultando el perfil y el historial…';result.innerHTML='';let tag;try{tag='#'+BrawlStarsData.cleanTag(rawTag)}catch(error){status.className='player-lookup-status invalid';status.textContent=error.message;return}const options={};try{const [profileResult,battleResult]=await Promise.allSettled([BrawlStarsData.loadPlayer(tag,options),BrawlStarsData.loadPlayerBattleLog(tag,options)]);if(requestId!==playerSearchRequestId||!root.isConnected||currentPage!=='player-search')return;if(profileResult.status==='rejected')throw profileResult.reason;const profile=profileResult.value,battles=battleResult.status==='fulfilled'?battleResult.value.slice().sort((a,b)=>String(b.battleTime||'').localeCompare(String(a.battleTime||''))).slice(0,3):[],profileIconId=/^\d{1,12}$/.test(String(profile.icon?.id)) ? String(profile.icon.id) : null;
if (profileIconId) playerProfileIconCache.set(normalizedPlayerTag(tag), profileIconId);
if(!portraitFilesPromise)portraitFilesPromise=fetch('./assets/brawlers.json').then(response=>{if(!response.ok)throw new Error('No se pudieron cargar los retratos.');return response.json()});if(!portraitFileIndex)portraitFileIndex=await portraitFilesPromise;if(requestId!==playerSearchRequestId||!root.isConnected||currentPage!=='player-search')return;const ranked = profile.ranked || profile.rankedStats || {};
const currentRank = rankedName(profile.rankedRankName, ranked.current, ranked.currentTier, ranked.tierName,
  profile.currentRankedTier, profile.rankedCurrentTier, profile.rankedTierName, profile.rankedTier, profile.currentRank);
const highestRank = rankedName(profile.highestAllTimeRankedRankName, ranked.highestAllTime,
  ranked.highest, ranked.highestTier, ranked.peakTier, profile.highestRankedRankName,
  profile.rankedHighestRankName, profile.rankedPeakRankName, profile.highestRankedTierName);
const unavailable='No disponible en la respuesta de la API',profilePhoto=profileIconId?`<img class="player-profile-large" src="https://cdn.brawlify.com/profile-icons/regular/${profileIconId}.png" alt="Retrato de ${escapeHtml(profile.name)}">`:'<div class="player-profile-large player-profile-placeholder">♟</div>',metric=(label,value)=>`<article class="player-stat"><span>${label}</span><strong>${escapeHtml(value===undefined||value===null||value===''?unavailable:String(value))}</strong></article>`,sample=battleResult.status==='fulfilled'?battleResult.value.map(battle=>({...battle,playerTag:tag})):[],taggedBattles=battles.map(battle=>({...battle,playerTag:tag})),recentHtml=battles.length?renderPlayerRecentHistory({...active(),apiBattles:taggedBattles},tag,profile.name):'<div class="empty-state"><strong>Sin partidas recientes disponibles</strong>El historial de Brawl Stars no devolvió partidas para este tag.</div>';result.innerHTML=`<section class="searched-player-profile"><header class="searched-player-heading">${profilePhoto}<div><div class="eyebrow">PERFIL DE JUGADOR</div><h2>${escapeHtml(profile.name)}</h2><span>${escapeHtml(profile.tag||tag)}</span></div></header><div class="player-stats-grid">${metric('Copas actuales',profile.trophies)}${metric('Récord de copas',profile.highestTrophies)}${metric('Competitivo actual',currentRank)}${metric('Mejor rango histórico',highestRank || 'Sin datos')}</div></section><section class="searched-player-battles"><div class="view-heading"><div><div class="eyebrow">HISTORIAL</div><h2>3 partidas recientes</h2><p>Jugadores, perfiles, brawlers, estelar y modo de juego.</p></div></div>${battleResult.status==='rejected'?`<div class="empty-state"><strong>No se pudo cargar el historial</strong>${escapeHtml(battleResult.reason.message||'La API no devolvió las partidas.')}</div>`:recentHtml}</section>`;refreshResultLabels(result);result.insertAdjacentHTML('beforeend',brawlSummary('Estadísticas del historial disponible',BrawlStarsData.summarizeBattles(sample,[tag])));status.className='player-lookup-status valid';status.textContent=profile.cachedAt?'Copia local del '+new Date(profile.cachedAt).toLocaleString()+' · '+profile.name:`Perfil cargado · ${profile.name}`}catch(error){if(requestId!==playerSearchRequestId||currentPage!=='player-search')return;status.className='player-lookup-status invalid';status.textContent=error.status===404?'No se encontró ningún jugador con ese tag.':error.status===401||error.status===403?'La API rechazó el token o la IP desde la que se conecta.':error.message||'No se pudo cargar el perfil.'}}function renderGroupStandings(tournament) {
  if (!tournament.groups?.length) return '';
  const groupStage = {
    ...tournament,
    teams: tournament.teams.map(team => ({ ...team })),
    rounds: tournament.rounds.filter(round => round.phase === 'groups')
  };
  TournamentBracket.updateRecords(groupStage);
  return '<div class="group-standings">' + tournament.groups.map(group => {
    const rows = TournamentBracket.rankTeamsOf(groupStage, group.teamIds);
    return `<div class="table-wrap"><table class="ranking"><caption>${escapeHtml(group.name)}</caption>
      <thead><tr><th>Equipo</th><th>Puntos</th><th>Victorias</th><th>Derrotas</th></tr></thead>
      <tbody>${rows.map(team => `<tr><td>${escapeHtml(team.name)}</td><td>${team.points}</td><td>${team.wins}</td>
        <td>${team.losses}</td></tr>`).join('')}</tbody></table></div>`;
  }).join('') + '</div>';
}

function exportControls(tournament) {
  const panel = document.createElement('div');
  panel.className = 'export-actions';
  const choices = [
    ['Bracket SVG', () => TournamentExport.download('bracket.svg', TournamentExport.bracketSvg(tournament), 'image/svg+xml')],
    ['Bracket PNG', () => TournamentExport.png('bracket.png', TournamentExport.bracketSvg(tournament))],
    ['Clasificación PNG', () => TournamentExport.png('clasificacion.png', TournamentExport.standingsSvg(tournament))],
    ['Clasificación CSV', () => TournamentExport.download('clasificacion.csv', TournamentExport.standingsCsv(tournament), 'text/csv;charset=utf-8')],
    ['Resultados CSV', () => TournamentExport.download('resultados.csv', TournamentExport.resultsCsv(tournament), 'text/csv;charset=utf-8')],
    ['Copia de seguridad JSON', () => TournamentExport.download('torneo.json', JSON.stringify(TournamentData.portable(tournament), null, 2), 'application/json')]
  ];
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Exportar';
  summary.className = 'menu-item';
  details.append(summary);
  choices.forEach(([label, action]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu-item';
    button.textContent = label;
    button.addEventListener('click', async () => {
      try {
        await action();
        details.open = false;
      } catch {
        toast('No se pudo generar la descarga.');
      }
    });
    details.append(button);
  });
  panel.append(details);
  return panel;
}
function renderPage(page){bracketHeadingObserver?.disconnect();$('#bracket-area')?.bracketObserver?.disconnect();if(!canEditTournament()&&!['bracket','standings','recent'].includes(page))page='bracket';currentPage=page;const t=active();if(!t)return;const root=$('#main-view');globalThis.TournamentOptions?.applyTheme?.(t,tournament);if(page==='player-search'){renderPlayerLookup(root);return}if(page==='test-result'){renderTestResult(root);return}if(page==='bracket'){root.innerHTML=`<div class="bracket-screen${isKnockout(t) ? ' bracket-knockout' : ''}" id="bracket-screen"><div class="view-heading"><div><div class="eyebrow">${escapeHtml(t.name)}</div><h1>Vista de bracket</h1></div><div class="bracket-view-actions">${canEditTournament()&&!t.trackingEnabled?'<button class="primary" id="start-tracking">Iniciar torneo y seguimiento</button>':t.trackingEnabled?'<span class="pill">Seguimiento activo</span>':''}<button type="button" class="primary" id="expand-bracket" aria-pressed="false">⛶ Pantalla completa</button></div></div><div class="bracket" id="bracket-area"></div></div>`;$('#start-tracking')?.addEventListener('click',beginTracking);root.querySelector('.bracket-view-actions').append(exportControls(t));
const zoomControls=document.createElement('div');zoomControls.className='zoom-controls';
zoomControls.innerHTML='<button type="button" class="menu-item" data-zoom="out" aria-label="Reducir bracket">−</button><button type="button" class="menu-item" data-zoom="in" aria-label="Ampliar bracket">+</button><button type="button" class="menu-item" data-zoom="fit">Ajustar</button>';
root.querySelector('.bracket-view-actions').append(zoomControls);
if(root.querySelector('#bracket-area').addEventListener)bracketGestures(root.querySelector('#bracket-area'));
zoomControls.onclick = event => {
  const action = event.target.dataset.zoom;
  const content = bracketContent($('#bracket-area'));
  if (!action || !content) return;
  const currentZoom = Number(content.style.zoom) || 1;
  bracketZoom = action === 'fit' ? 'fit' : Math.min(2, Math.max(.1, currentZoom + (action === 'in' ? .1 : -.1)));
  applyBracketZoom();
};
if (canEditTournament()) {
  const simulate = document.createElement('button');
  simulate.type = 'button';
  simulate.className = 'menu-item';
  simulate.textContent = 'Simular este torneo';
  simulate.onclick = () => {
    closeMatchDetails();
    simulationReturnPage = 'bracket';
    simulationSeed = TournamentSimulation.copy(t);
    simulation = structuredClone(simulationSeed);
    show('simulation');
    setSimulationFields();
    storeSimulation();
  };
  root.querySelector('.bracket-view-actions').append(simulate);
}
renderBracket(t);
const screen = $('#bracket-screen');
const expandButton = $('#expand-bracket');
expandButton?.addEventListener('click', async () => {
  if (screen.classList.contains('bracket-expanded')) screen.classList.remove('bracket-expanded');
  else if (document.fullscreenElement === screen) await document.exitFullscreen();
  else {
    try { await screen.requestFullscreen(); }
    catch { screen.classList.add('bracket-expanded'); }
  }
  syncBracketFullscreen();
});
if (isKnockout(t) && typeof ResizeObserver === 'function') {
  bracketHeadingObserver = new ResizeObserver(applyBracketZoom);
  bracketHeadingObserver.observe(screen.querySelector('.view-heading'));
}
return}if(page==='standings'){const rows=TournamentExport.standings(t),selectedTeam=t.teams.find(team=>team.id===selectedStandingsTeamId);let teamDetails='';if(selectedTeam){const members=(selectedTeam.players||[]).map((name,index)=>({name,tag:selectedTeam.playerTags?.[index]||''})),selectedMember=members.find(member=>normalizedPlayerTag(member.tag)===normalizedPlayerTag(selectedRecentPlayerTag));teamDetails=`<section class="standings-team-detail"><div class="standings-team-detail-head"><div><div class="eyebrow">INTEGRANTES</div><h2>${escapeHtml(selectedTeam.name)}</h2></div><button type="button" class="close-menu" data-close-standings-detail aria-label="Cerrar integrantes">×</button></div><div class="standings-roster">${members.length?members.map(member=>`<article class="standings-player">${renderStandingsPlayerAvatar(member)}<div class="standings-player-info"><strong>${escapeHtml(member.name)}</strong><small>${member.tag?escapeHtml(member.tag):'Sin tag registrado'}</small></div><button type="button" class="recent-player-button" data-player-recent="${escapeHtml(member.tag)}" ${member.tag?'':'disabled'}>Partidas recientes</button></article>`).join(''):'<p class="match-no-players">Este equipo aún no tiene integrantes registrados.</p>'}</div>${selectedRecentPlayerTag?renderPlayerRecentHistory(t,selectedRecentPlayerTag,selectedMember?.name):''}</section>`}root.innerHTML=`<div class="view-heading"><div><div class="eyebrow">${escapeHtml(t.name)}</div><h1>Clasificación general</h1><p>Pulsa un equipo para consultar sus integrantes.</p></div></div>${rows.length?`<div class="table-wrap"><table class="ranking"><thead><tr><th>#</th><th>Equipo</th><th>Victorias</th><th>Derrotas</th><th>Puntos</th><th>Estado</th></tr></thead><tbody>${rows.map((team,i)=>`<tr><td class="rank">${String(team.position).padStart(2,'0')}</td><td><button type="button" class="standings-team-link" data-team-members="${escapeHtml(team.id)}">${escapeHtml(team.name)}<small>VER INTEGRANTES ↗</small></button></td><td>${team.won}</td><td>${team.lost}</td><td><strong>${team.points||0}</strong></td><td>${escapeHtml(team.status)}</td></tr>`).join('')}</tbody></table></div>${teamDetails}`:`<div class="empty-state"><strong>Aún no hay clasificación</strong>Añade equipos al torneo para empezar a seguir sus resultados.</div>`}${renderGroupStandings(t)}`;root.querySelector('.view-heading')?.append(exportControls(t));refreshResultLabels(root);if(selectedTeam)void loadStandingsPlayerAvatars(root);root.querySelectorAll('[data-team-members]').forEach(button=>button.addEventListener('click',()=>{const teamId=button.dataset.teamMembers;if(selectedStandingsTeamId===teamId){closeStandingsTeam(root);return}selectedStandingsTeamId=teamId;selectedRecentPlayerTag='';renderPage('standings')}));root.querySelectorAll('[data-player-recent]:not([disabled])').forEach(button=>button.addEventListener('click',()=>{selectedRecentPlayerTag=button.dataset.playerRecent;renderPage('standings');void pollTrackedPlayers(t)}));root.querySelector('[data-close-standings-detail]')?.addEventListener('click',()=>closeStandingsTeam(root));return}if(page==='options'){renderTournamentOptions(t,root);return}
if(page==='recent'){const battles=(t.apiBattles||[]);root.innerHTML=`<div class="view-heading"><div><div class="eyebrow">${escapeHtml(t.name)}</div><h1>Partidas recientes</h1><p>Historial detectado en las cuentas con tag registrado.</p></div></div>${t.trackingError?`<div class="empty-state"><strong>No se pudo consultar la API</strong>${escapeHtml(t.trackingError)}</div>`:''}${battles.length?`<div class="table-wrap"><table class="ranking"><thead><tr><th>Fecha</th><th>Jugador seguido</th><th>Modo</th><th>Mapa</th><th>Resultado</th><th>Participantes</th></tr></thead><tbody>${battles.map(b=>`<tr><td>${escapeHtml(BrawlStarsData.formatBattleTime(b.battleTime))}</td><td>${escapeHtml(BrawlStarsData.battleReports(b).map(report=>report.tag).join(', ')||'—')}</td><td>${escapeHtml(b.mode||'—')}</td><td>${escapeHtml(b.map||'—')}</td><td>${escapeHtml(BrawlStarsData.battleReports(b).filter(report=>report.result).map(report=>report.tag+': '+({victory:'Victoria',defeat:'Derrota',draw:'Empate'}[report.result]||report.result)).join(' · ')||'—')}</td><td>${escapeHtml((b.participants||[]).map(p=>`${p.name||'—'}${p.brawler?` (${p.brawler})`:''}`).join(', ')||'—')}</td></tr>`).join('')}</tbody></table></div>`:`<div class="empty-state"><strong>${t.trackingEnabled?'Esperando partidas':'Seguimiento aún no iniciado'}</strong>Inicia el torneo y activa el seguimiento en la ficha de un cruce.</div>`}${battles.length?tournamentBrawlSummaries(t,battles):''}`;return}const config={teams:['Equipos','Gestiona los equipos que participan en el torneo.','♟'],recent:['Partidas recientes','Sigue los últimos resultados de tu torneo.','◷'],options:['Opciones del torneo','Personaliza la configuración de tu competición.','⚙']}[page];root.innerHTML=`<div class="view-heading"><div><div class="eyebrow">${escapeHtml(t.name)}</div><h1>${config[0]}</h1><p>${config[1]}</p></div>${page==='teams'?'<div class="team-page-actions"><button class="menu-item" id="open-team-import" type="button">Importar equipos</button><button class="primary" id="add-team">＋ Añadir equipo</button></div>':''}</div>${page==='teams'?'<section id="team-import-panel" class="hidden"></section><details class="options-form" id="team-tag-check"></details>':''}${page==='teams'&&t.teams.length?`<div class="table-wrap"><table class="ranking"><thead><tr><th>#</th><th>Equipo</th><th>Jugadores · tag</th><th>Victorias</th><th>Derrotas</th><th>Acciones</th></tr></thead><tbody>${t.teams.map((x,i)=>`<tr><td class="rank">${String(i+1).padStart(2,'0')}</td><td><strong>${escapeHtml(x.name)}</strong></td><td>${(x.players||[]).map((player,j)=>`${escapeHtml(player)}${x.playerTags?.[j]?` <small>${escapeHtml(x.playerTags[j])}</small>`:''}`).join('<br>')}</td><td>${x.wins||0}</td><td>${x.losses||0}</td><td class="team-actions"><button class="team-edit-btn" type="button" data-edit-team="${escapeHtml(x.id)}">Editar</button>${canRebuildBracket(t)?`<button class="team-edit-btn" type="button" data-remove-team="${escapeHtml(x.id)}">Quitar</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:`<div class="empty-state"><strong>${page==='teams'?'Aún no hay equipos':page==='recent'?'Todavía no hay partidas':'En preparación'}</strong>${page==='teams'?'Añade participantes para poner en marcha el torneo.':'Los resultados aparecerán aquí cuando empiecen las partidas.'}</div>`}`;if(page==='teams'){mountTagCheck();mountTeamImport(t)}$('#add-team')?.addEventListener('click',addTeam);$$('[data-edit-team]').forEach(button=>button.addEventListener('click',()=>{const team=t.teams.find(item=>item.id===button.dataset.editTeam);if(team)openTeamModal(team)}));$$('[data-remove-team]').forEach(button=>button.onclick=()=>removeTeam(t,button.dataset.removeTeam))}
function renderTournamentOptions(t, root) {
  const scoring = TournamentBracket.normalizeScoring(t.scoring);
  const format = TournamentBracket.normalizeFormat(t.format);
  const pairing = TournamentBracket.normalizePairing(t.pairing, format);
  const pairingOptions = Object.entries(TournamentBracket.PAIRING_MODES).map(([value, label]) =>
    `<option value="${value}"${value === pairing ? ' selected' : ''}>${escapeHtml(label)}</option>`
  ).join('');
  const pointFields = [['win', 'Victoria'], ['draw', 'Empate'], ['loss', 'Derrota']].map(([key, label]) =>
    `<label class="scoring-field" for="scoring-${key}"><span>${label}</span>
      <input class="name-input scoring-input" id="scoring-${key}" type="number" min="0" max="999" step="1"
        inputmode="numeric" value="${scoring[key]}">
    </label>`
  ).join('');
  const formatOptions = Object.entries(TournamentBracket.FORMATS).map(([value, label]) =>
    `<option value="${value}"${value === format ? ' selected' : ''}>${escapeHtml(label)}</option>`
  ).join('');
  const hasActivity = TournamentBracket.hasMatchActivity(t);
  const seriesOptions = TournamentBracket.BEST_OF.map(value =>
    `<option value="${value}"${value === scoring.bestOf ? ' selected' : ''}>Mejor de ${value}</option>`
  ).join('');
  root.innerHTML = `
    <div class="view-heading"><div><div class="eyebrow">${escapeHtml(t.name)}</div><h1>Opciones del torneo</h1></div></div>
    <form id="rename-form" class="options-form">
      <label for="rename-name" class="field-label">Nombre del torneo</label>
      <input id="rename-name" class="name-input" maxlength="48" value="${escapeHtml(t.name)}" required>
      <div class="form-actions"><span class="hint">${t === sharedTournament
        ? 'Los cambios se sincronizan con la sesión.' : 'Los cambios se guardan en este navegador.'}</span>
        <button class="primary" type="submit">Guardar cambios</button></div>
      <div class="menu-divider"></div>
      <button class="menu-item" id="import-background" type="button"><span class="menu-icon">▧</span>Importar imagen o vídeo para el fondo</button>
    </form>
    <form id="scoring-form" class="options-form">
      <div class="eyebrow">REGLAS DEL TORNEO</div>
      <div class="scoring-grid">${pointFields}</div>
      <div class="scoring-grid">
        <label class="scoring-field" for="tournament-format"><span>Formato</span>
          <select class="name-input" id="tournament-format" aria-describedby="format-help">${formatOptions}</select>
        </label>
        <label class="scoring-field" for="scoring-bestof"><span>Serie</span>
          <select class="name-input" id="scoring-bestof">${seriesOptions}</select>
        </label>
      </div>
      <p id="format-help">${hasActivity
        ? 'Si eliges otro formato, se creará un torneo con los mismos equipos. El original conserva sus cruces y resultados.'
        : 'Puedes cambiar el formato antes de que haya actividad en un cruce. Al guardar se vuelve a sortear el cuadro.'}</p>
      <label class="scoring-field" for="tournament-pairing">
        <span>Emparejamiento de las próximas rondas</span>
        <select class="name-input" id="tournament-pairing" aria-describedby="pairing-help">${pairingOptions}</select>
      </label>
      <p id="pairing-help">Por puntos, se cruzan los equipos con posiciones próximas por puntuación. Al azar, el sorteo ignora la clasificación.</p>
      <p>En liga y en la fase de grupos, el calendario es de todos contra todos.</p>
      <label class="scoring-toggle"><input type="checkbox" id="scoring-bronze" ${scoring.bronze ? 'checked' : ''}>
        <span>El partido por el bronce suma puntos</span>
      </label>
      <div class="form-actions">
        <span class="hint">La serie general se aplica a los enfrentamientos nuevos o pendientes que la hereden.</span>
        <button class="menu-item" id="reset-scoring" type="button">Restablecer 3-1-0</button>
        <button class="primary" type="submit">Guardar reglas</button>
      </div>
    </form>`;
  const collection = document.createElement('div');
  collection.className = 'options-form';
  for (const [label, action] of [
    ['Exportar torneo JSON', () => TournamentExport.download('torneo.json', TournamentLibrary.encode(t), 'application/json')],
    ['Guardar copia de seguridad', async () => { await TournamentLibrary.checkpoint(t); toast('Copia guardada'); }],
    ['Duplicar torneo', () => duplicateTournament(t)],
    ['Guardar como plantilla', async () => {
      const name = prompt('Nombre de la plantilla',t.name)?.trim().slice(0,48);
      if (!name) return;
      const copy = TournamentData.portable({ ...t, id:newId(), name, teams:[], rounds:[], groups:[], apiBattles:[], trackingEnabled:false, startedAt:null });
      await TournamentLibrary.checkpoint(copy,'template'); toast('Plantilla guardada');
    }]
  ]) {
    const button = document.createElement('button'); button.className = 'menu-item'; button.type = 'button'; button.textContent = label;
    button.onclick = () => Promise.resolve().then(action).catch(error=>toast(error.message));
    collection.append(button);
  }
  root.append(collection);
  if(t!==sharedTournament || sessions.room.controlsVersion) TournamentOptions.mount(t,root,{save,escape:escapeHtml,redraw:()=>renderPage('options'),toast,editable:()=>active()===t && canEditTournament()});
  $('#rename-form').onsubmit = event => {
    event.preventDefault();
    const name = $('#rename-name').value.trim();
    if (!name) return;
    t.name = name;
    save(t);
    $('#active-name').textContent = name;
    renderPage('options');
    toast('Torneo actualizado');
  };
  $('#reset-scoring').addEventListener('click', () => {
    $('#scoring-win').value = 3;
    $('#scoring-draw').value = 1;
    $('#scoring-loss').value = 0;
    $('#scoring-win').focus();
  });
  const formatField = $('#tournament-format');
  const rulesForm = $('#scoring-form');
  const saveButton = rulesForm.querySelector('button[type="submit"]');
  formatField.addEventListener('change', () => {
    saveButton.textContent = hasActivity && formatField.value !== format ? 'Crear torneo con este formato' : 'Guardar reglas';
  });
  rulesForm.addEventListener('submit', event => {
    event.preventDefault();
    if (active() !== t || !canEditTournament()) return;
    function readPoints(id) {
      const value = $(id).value.trim();
      return /^\d+$/.test(value) ? Math.min(999, Number(value)) : null;
    }
    const win = readPoints('#scoring-win');
    const draw = readPoints('#scoring-draw');
    const loss = readPoints('#scoring-loss');
    if ([win, draw, loss].includes(null)) {
      toast('Usa números enteros entre 0 y 999');
      return;
    }
    const nextFormat = formatField.value;
    if (!Object.hasOwn(TournamentBracket.FORMATS, nextFormat)) return;
    if (nextFormat === 'ffa' && t === sharedTournament && !sessions.room.controlsVersion) return toast('La sesión usa un servidor anterior. Crea una copia local para usar Free For All.');
    const newScoring = {
      win, draw, loss, bronze: $('#scoring-bronze').checked,
      bestOf: TournamentBracket.normalizeBestOf($('#scoring-bestof').value)
    };
    const nextPairing = TournamentBracket.normalizePairing($('#tournament-pairing').value, nextFormat);
    if (format !== nextFormat && TournamentBracket.hasMatchActivity(t)) {
      forkTournamentFormat(t, nextFormat, newScoring, nextPairing);
      return;
    }
    if (format !== nextFormat && t === sharedTournament && sessions.room.referees?.some(referee => referee.assignments.length) &&
        !confirm('Al cambiar el formato se sortearán cruces nuevos. Tendrás que asignarlos de nuevo a los árbitros. ¿Continuar?')) return;
    TournamentBracket.preserveSeries(t);
    t.scoring = newScoring;
    t.pairing = nextPairing;
    if (format !== nextFormat) {
      t.format = nextFormat;
      TournamentBracket.prepareRounds(t);
      bracketZoom = null;
    } else TournamentBracket.updateRecords(t);
    save(t);
    renderPage('options');
    toast('Reglas guardadas');
  });
}

function duplicateTournament(t) {
  const dialog=$('#duplicate-dialog'), form=dialog.querySelector('form'),fields=form.elements;
  form.reset();fields.namedItem('name').value=t.name.slice(0,39)+' · copia';dialog.returnValue='';
  const update=()=>{
    fields.results.disabled=!fields.teams.checked || !fields.format.checked || !fields.rules.checked;
    fields.times.disabled=!fields.teams.checked || !fields.format.checked;
  };
  form.onchange=update;update();
  dialog.onclose=async ()=>{
    if(dialog.returnValue!=='copy')return;
    try {
      const copy=TournamentData.portable(t);
      copy.name=fields.namedItem('name').value.trim();copy.trackingEnabled=false;copy.startedAt=null;
      if(!fields.theme.checked)delete copy.theme;
      if(!fields.rules.checked){delete copy.rules;delete copy.scoring;delete copy.pairing;delete copy.ffa;}
      if(!fields.format.checked)copy.format='knockout';
      if(!fields.teams.checked)copy.teams=[];
      if(fields.results.disabled || !fields.results.checked){
        const previous=copy.rounds;
        copy.apiBattles=[];TournamentBracket.prepareRounds(copy);
        if(fields.times.checked && !fields.times.disabled) {
          const pairKey=m=>JSON.stringify([...m.teamIds].sort());
          const times=new Map(previous.flatMap(r=>r.matches.filter(m=>m.schedule).map(m=>[pairKey(m),m.schedule])));
          copy.rounds.forEach(r=>r.matches.forEach(m=>{if(times.has(pairKey(m)))m.schedule=times.get(pairKey(m));}));
        }
      } else if(!fields.times.checked)copy.rounds.forEach(r=>r.matches.forEach(m=>delete m.schedule));
      await importTournament(copy);toast('Duplicado en Mis torneos');
    }catch(error){toast(error.message);}
  };
  dialog.showModal();
}

async function importTournament(data, restore = false) {
  const original = restore && tournaments.find(item => item.id === data.id);
  if (original) {
    if (!confirm('¿Restaurar sobre «' + original.name + '»? Se conservará una copia del estado actual.')) return false;
    await sessions.ensureClosed(original.id);
    await TournamentLibrary.checkpoint(original);
    data.rev = original.rev;
    const index = tournaments.indexOf(original);
    tournaments[index] = data;
    if (!save(data)) { tournaments[index] = original; throw new Error('No se pudo guardar la restauración.'); }
  } else {
    data.id = newId(); data.rev = 0;
    tournaments.unshift(data);
    if (!save(data)) { tournaments.shift(); throw new Error('No se pudo guardar el nuevo torneo.'); }
  }
  renderHome();
  return true;
}

async function libraryEntries() {
  const root = $('#library-entries');
  const days=Number(readStored('bracket-trash-days').value) || 0;
  $('#trash-retention').value=String(days);
  if([7,30,90].includes(days))await TournamentLibrary.dropTrash(Date.now()-days*86400000);
  const records = (await TournamentLibrary.entries()).sort((a,b) => b.at - a.at);
  root.replaceChildren();
  for (const entry of records) {
    const line = document.createElement('div'), label = document.createElement('p');
    const kinds = { trash:'Papelera', backup:'Copia', template:'Plantilla' };
    label.textContent = kinds[entry.kind] + ' · ' + entry.data.name + ' · ' + new Date(entry.at).toLocaleString();
    line.append(label);
    const button = (text, action) => {
      const control = document.createElement('button');
      control.className = 'menu-item'; control.textContent = text;
      control.onclick = () => action().catch(error => toast(error.message)); line.append(control);
    };
    button(entry.kind === 'template' ? 'Crear desde plantilla' : 'Restaurar', async () => {
      const data = TournamentData.portable(entry.data);
      if (await importTournament(data, entry.kind !== 'template')) {
        if (entry.kind === 'trash') await TournamentLibrary.remove(entry.key);
        await libraryEntries();
      }
    });
    if(entry.kind==='template')button('Editar plantilla',async()=>{
      const name=prompt('Nombre de la plantilla',entry.data.name)?.trim().slice(0,48);
      if(!name)return;
      const sourceId=prompt('Copia las reglas de un torneo indicando su número, o deja vacío para conservarlas.\n'+
        tournaments.map((t,i)=>(i+1)+'. '+t.name).join('\n'),'');
      if(sourceId===null)return;
      const source=sourceId.trim()?tournaments[Number(sourceId)-1]:entry.data;
      if(!source)throw new Error('Elige un torneo de la lista.');
      entry.data=TournamentData.portable({...source,id:entry.data.id,name,teams:[],rounds:[],groups:[],apiBattles:[],trackingEnabled:false,startedAt:null});
      await TournamentLibrary.update(entry);await libraryEntries();
    });
    button('Eliminar definitivamente', async () => {
      if (confirm('¿Eliminar esta entrada definitivamente?')) { await TournamentLibrary.remove(entry.key); await libraryEntries(); }
    });
    root.append(line);
  }
}
$('#trash-retention').onchange=event=>{
  const days=Number(event.target.value);
  if(days && !confirm('¿Eliminar definitivamente las entradas de la papelera que superen '+days+' días?')){libraryEntries().catch(error=>toast(error.message));return;}
  if(!writeStored('bracket-trash-days',days))return toast('No se pudo guardar la preferencia.');
  libraryEntries().catch(error=>toast(error.message));
};
$('#empty-trash').onclick=async()=>{
  if(!confirm('¿Eliminar definitivamente todos los torneos de la papelera?'))return;
  try{await TournamentLibrary.dropTrash(Date.now());await libraryEntries();}catch(error){toast(error.message);}
};
$('#open-library').onclick = () => { $('#library-dialog').showModal(); libraryEntries().catch(error=>toast(error.message)); };
$('#import-json').onchange = async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 24 * 1024 * 1024) throw new Error('La copia supera los 24 MB.');
    const data = TournamentLibrary.decode(await file.text());
    const restore = tournaments.some(item => item.id === data.id) && confirm('¿Restaurar el torneo existente? Cancelar importa una copia nueva.');
    await importTournament(data, restore);
  } catch(error) { toast(error.message); } finally { event.target.value = ''; }
};

function forkTournamentFormat(tournament, format, scoring, pairing) {
  const suffix = ' · nuevo formato';
  const copy = {
    id: newId(), name: tournament.name.slice(0, 48 - suffix.length) + suffix,
    createdAt: new Date().toISOString(), format, scoring, pairing,
    teams: structuredClone(tournament.teams), rounds: [], apiBattles: [], rev: 0
  };
  TournamentBracket.prepareRounds(copy);
  tournaments.unshift(copy);
  if (!save(copy)) {
    tournaments = tournaments.filter(item => item !== copy);
    toast('No se pudo guardar el nuevo torneo');
    return;
  }
  if (sharedTournament) sessions.leave();
  openTournament(copy.id);
  toast('Torneo creado con el nuevo formato');
}

function mountTeamImport(t){
  const panel=$('#team-import-panel');
  panel.innerHTML=`<form class="options-form team-import-form">
    <label class="field-label" for="team-import-file">Archivo Excel, ODS o CSV</label>
    <input id="team-import-file" type="file" accept=".xlsx,.xls,.ods,.csv">
    <label class="field-label" for="team-import-link">O enlace a una hoja compartida de Google Sheets</label>
    <input class="name-input" id="team-import-link" type="url" placeholder="https://docs.google.com/spreadsheets/…">
    <p>Usa las columnas Equipo, Jugador y Tag (opcional), con un jugador por fila. Se lee la primera pestaña de los archivos.</p>
    <p>Se comprueba el formato de los tags al importar. Para consultar el perfil, abre Editar en el equipo.</p>
    <button class="primary" type="submit">Crear equipos</button>
    <output role="status" aria-live="polite"></output>
  </form>`;
  $('#open-team-import').addEventListener('click',()=>{
    panel.classList.toggle('hidden');
    if(!panel.classList.contains('hidden'))panel.querySelector('input').focus();
  });
  panel.querySelector('form').addEventListener('submit',async event=>{
    event.preventDefault();
    const button=panel.querySelector('button'), status=panel.querySelector('output');
    if(button.disabled)return;
    button.disabled=true;
    try{
      if(!canRebuildBracket(t))throw new Error('Importa los equipos antes de iniciar el torneo o guardar resultados.');
      status.textContent='Leyendo la hoja…';
      const rows=await TeamImport.readRows($('#team-import-file').files[0],$('#team-import-link').value.trim());
      if(active()!==t||!panel.isConnected)return;
      if(!canRebuildBracket(t))throw new Error('El torneo ya ha empezado.');
      const teams=TeamImport.parseRows(rows,{cleanTag:BrawlStarsData.cleanTag,existingTeams:t.teams}).map(createTeam);
      const bracketBeforeImport={rounds:t.rounds,groups:t.groups};
      t.teams.push(...teams);
      TournamentBracket.prepareRounds(t);
      if(!save(t)){
        t.teams.splice(-teams.length);
        Object.assign(t, bracketBeforeImport);
        status.textContent='No se pudieron guardar los equipos en este navegador.';
        return;
      }
      renderPage('teams');
      toast(teams.length===1?'1 equipo importado':teams.length+' equipos importados');
    }catch(error){status.textContent=error.message}
    finally{button.disabled=false}
  });
}

function mountTagCheck(){
  const check=$('#team-tag-check');
  check.innerHTML='<summary>Probar tag</summary><form id="api-test" class="options-form"><label class="field-label" for="api-test-tag">Tag de jugador</label><input class="name-input" id="api-test-tag" placeholder="#8PJRRG2C" required autocomplete="off"><button class="menu-item" type="submit">Probar conexión</button></form><div id="api-test-status" class="tag-status" role="status" aria-live="polite"></div>';
  $('#api-test').addEventListener('submit',async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('button'), status=$('#api-test-status');
    if(button.disabled)return;
    button.disabled=true;
    status.className='tag-status checking';
    status.textContent='Consultando el perfil…';
    try{showPlayerProfile(status,await BrawlStarsData.loadPlayer($('#api-test-tag').value))}
    catch(error){status.className='tag-status invalid';status.textContent=error.message}
    finally{button.disabled=false}
  });
}
function showPlayerProfile(status,player){
  status.className='tag-status valid';
  status.textContent='✓ '+player.name+(Number.isFinite(player.trophies)?' · '+player.trophies+' trofeos':'');
  if(Number.isSafeInteger(player.icon?.id)&&player.icon.id>0){
    playerProfileIconCache.set(normalizedPlayerTag(player.tag), player.icon.id);
    const image=document.createElement('img');
    image.src='https://cdn.brawlify.com/profile-icons/regular/'+player.icon.id+'.png';
    image.width=image.height=24;
    image.alt='';
    image.onerror=()=>image.remove();
    status.prepend(image,' ');
  }
}
function createTeam(data){return {id:newId(),...data,wins:0,losses:0,draws:0,points:0}}
function removeTeam(tournament, id) {
  if (!canEditTournament() || !canRebuildBracket(tournament)) return;
  const team = tournament.teams.find(item => item.id === id);
  if (!team || !confirm('¿Quitar a «' + team.name + '» del torneo?')) return;
  tournament.teams = tournament.teams.filter(item => item !== team);
  TournamentBracket.prepareRounds(tournament);
  save(tournament);
  renderPage('teams');
}

function canRebuildBracket(t){
  return !t.startedAt && !t.rounds?.some(round=>round.matches.some(TournamentBracket.matchStarted));
}
function playerNameInput(input){return $('#'+input.id.replace('-tag','-name'))}
function useApiButton(input){return $('#'+input.id.replace('-tag','-use-api'))}
function registeredTag(t,tag,teamId){
  return t.teams.some(team=>team.id!==teamId&&(team.playerTags||[]).some(value=>normalizedPlayerTag(value)===tag));
}
const tagRequests=new WeakMap();
async function validatePlayerTag(input){
  const status=$('#'+input.id.replace('-tag','-status')), value=input.value.trim(), t=active(), teamId=editingTeamId;
  const request={};
  tagRequests.set(input,request);
  const current=()=>tagRequests.get(input)===request&&input.value.trim()===value&&active()===t&&editingTeamId===teamId;
  try{
    const tag=BrawlStarsData.cleanTag(value);
    if($$('.player-tag-input').some(other=>other!==input&&normalizedPlayerTag(other.value)===tag)||registeredTag(t,tag,teamId)){
      throw new Error('Ese jugador ya está inscrito en este torneo.');
    }
    if(input.dataset.validatedValue===value)return {tag:'#'+tag,name:input.dataset.playerName};
    status.className='tag-status checking';
    status.textContent='Comprobando en Brawl Stars…';
    const player=await BrawlStarsData.loadPlayer(tag);
    if(current()){
      input.dataset.validatedValue=value;
      input.dataset.playerName=player.name;
      showPlayerProfile(status,player);
      useApiButton(input).classList.remove('hidden');
    }
    return {tag:'#'+tag,name:player.name};
  }catch(error){
    if(current()){status.className='tag-status invalid';status.textContent='✕ '+error.message}
    throw error;
  }
}
$$('.player-tag-input').forEach(input=>{
  let timer;
  useApiButton(input).addEventListener('click',()=>{
    if(input.dataset.validatedValue===input.value.trim()&&input.dataset.playerName){
      playerNameInput(input).value=input.dataset.playerName;
      playerNameInput(input).focus();
    }
  });
  input.addEventListener('input',()=>{
    clearTimeout(timer);
    tagRequests.delete(input);
    useApiButton(input).classList.add('hidden');
    delete input.dataset.validatedValue;
    delete input.dataset.playerName;
    const status=$('#'+input.id.replace('-tag','-status'));
    status.className='tag-status';
    status.textContent=input.value.trim()?'Comprobando tag…':'';
    if(input.value.trim())timer=setTimeout(()=>validatePlayerTag(input).catch(()=>{}),650);
  });
  input.addEventListener('blur',()=>{
    clearTimeout(timer);
    if(input.value.trim()&&input.dataset.validatedValue!==input.value.trim())validatePlayerTag(input).catch(()=>{});
  });
});
function openTeamModal(team=null){
  editingTeamId=team?.id||null;
  const form=$('#team-form');
  form.reset();
  $$('.player-tag-input').forEach((input,index)=>{
    const status=$('#'+input.id.replace('-tag','-status')), button=useApiButton(input);
    tagRequests.delete(input);
    delete input.dataset.validatedValue;
    delete input.dataset.playerName;
    button.classList.add('hidden');
    status.className='tag-status';
    status.textContent='';
    playerNameInput(input).value=team?.players?.[index]||'';
    input.value=team?.playerTags?.[index]||'';
    const apiName=team?.playerApiNames?.[index];
    if(input.value&&apiName){
      input.dataset.validatedValue=input.value;
      input.dataset.playerName=apiName;
      status.className='tag-status valid';
      status.textContent='✓ '+apiName;
      button.classList.remove('hidden');
    }
  });
  $('#team-name').value=team?.name||'';
  $('#team-modal-title').textContent=team?'Editar equipo':'Añadir equipo';
  $('#team-modal').querySelector('.eyebrow').textContent=team?'EDITAR PARTICIPANTES':'NUEVO PARTICIPANTE';
  form.querySelector('.modal-submit').textContent=team?'Guardar cambios':'Añadir y continuar';
  $('#team-modal').classList.remove('hidden');
  requestAnimationFrame(()=>$('#team-name').focus());
  $$('.player-tag-input').filter(input=>input.value&&!input.dataset.validatedValue)
    .forEach(input=>validatePlayerTag(input).catch(()=>{}));
}
function closeTeamModal(){editingTeamId=null;$$('.player-tag-input').forEach(input=>tagRequests.delete(input));$('#team-modal').classList.add('hidden')}function addTeam(){openTeamModal()}function canEditTournament() {
  return !sharedTournament || (sessions.room?.role === 'owner' && !sessions.room.finished);
}

let bracketZoom = null;
let bracketHeadingObserver;
function isKnockout(tournament) {
  return !!tournament && TournamentBracket.normalizeFormat(tournament.format) === 'knockout';
}

function bracketContent(area) {
  return area?.querySelector('.bracket-overview') || area?.querySelector('.bracket-grid');
}

function bracketZoomMode() {
  return bracketZoom ?? (isKnockout(active()) ? 'fit' : 1);
}

function applyBracketZoom() {
  const area = $('#bracket-area');
  const content = bracketContent(area);
  if (!content) return;
  const compact = isKnockout(active());
  if (compact && window.innerHeight > 0) {
    const screen = $('#bracket-screen');
    const expanded = document.fullscreenElement === screen || screen.classList.contains('bracket-expanded');
    const top = area.getBoundingClientRect().top + (expanded ? 0 : window.scrollY);
    area.style.height = Math.max(100, Math.floor(window.innerHeight - top - (expanded ? 15 : 2))) + 'px';
  }
  const zoom = bracketZoomMode();
  if (zoom === 'fit') {
    if (!area.clientWidth) return;
    const style = getComputedStyle(area);
    const width = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (width > 0 && content.offsetWidth) {
      const byHeight = compact && height > 0 ? height / content.offsetHeight : 1;
      content.style.zoom = String(Math.min(1, width / content.offsetWidth, byHeight));
    }
    area.scrollLeft = 0;
    if (compact) area.scrollTop = 0;
  } else content.style.zoom = String(zoom);
  area.drawConnections?.();
}

function bracketGestures(area) {
  function zoomAt(x,y,ratio) {
    const content=bracketContent(area);
    if(!content)return;
    const old=Number(content.style.zoom)||1, next=Math.min(2,Math.max(.1,old*ratio));
    const box=area.getBoundingClientRect(), left=x-box.left, top=y-box.top;
    const targetX=(area.scrollLeft+left)*next/old-left, targetY=(area.scrollTop+top)*next/old-top;
    bracketZoom=next;applyBracketZoom();area.scrollTo(targetX,targetY);
  }
  area.addEventListener('wheel',event=>{
    if(!event.ctrlKey && !event.metaKey)return;
    event.preventDefault();zoomAt(event.clientX,event.clientY,Math.exp(-Math.max(-120,Math.min(120,event.deltaY))*.008));
  },{passive:false});
  let distance=0, drag;
  const span=touches=>Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
  area.addEventListener('touchstart',event=>{distance=event.touches.length===2?span(event.touches):0;},{passive:true});
  area.addEventListener('touchmove',event=>{
    if(event.touches.length!==2 || !distance)return;
    event.preventDefault();const [a,b]=event.touches,next=span(event.touches);zoomAt((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2,next/distance);distance=next;
  },{passive:false});
  area.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==0||event.target.closest('button,input,select,[role=button]'))return;
    drag=[event.clientX,event.clientY,area.scrollLeft,area.scrollTop];area.setPointerCapture(event.pointerId);
  });
  area.addEventListener('pointermove',event=>{if(drag)area.scrollTo(drag[2]+drag[0]-event.clientX,drag[3]+drag[1]-event.clientY);});
  area.addEventListener('lostpointercapture',()=>{drag=null;});
}

function syncBracketFullscreen() {
  const screen = $('#bracket-screen');
  const button = $('#expand-bracket');
  if (!screen || !button) return;
  const expanded = document.fullscreenElement === screen || screen.classList.contains('bracket-expanded');
  button.textContent = expanded ? '⛶ Volver al bracket' : '⛶ Pantalla completa';
  button.setAttribute('aria-pressed', String(expanded));
  applyBracketZoom();
}

window.addEventListener('resize', applyBracketZoom);
document.addEventListener('fullscreenchange', syncBracketFullscreen);

function renderBracket(t) {
  const area = $('#bracket-area');
  const { scrollLeft, scrollTop } = area;
  const animation = bracketAnimation;
  bracketAnimation = null;
  TournamentBracket.render(t, area, {
    escapeHtml, save: () => save(t), toast, animation, compact: true,
    readOnly: !canEditTournament(), assigned: t === sharedTournament && sessions.room.canScore !== false ? sessions.room.assignments : undefined,
    onPlacements:(id,places)=>sessions.placements(id,places),
    openMatch: (roundIndex, matchIndex) => openMatchDetails(t, roundIndex, matchIndex),
    onRoundBestOf: canEditTournament() ? (roundIndex, value) => {
      if (TournamentBracket.setRoundBestOf(t, roundIndex, value)) {
        save(t);
        renderBracket(t);
      }
    } : undefined,
    onUpdate: effect => {
      bracketAnimation = effect;
      renderBracket(t);
    }
  });
  applyBracketZoom();
  if (bracketZoomMode() !== 'fit') {
    area.scrollLeft = scrollLeft;
    area.scrollTop = scrollTop;
  }
}

function renderMatchDetails(t) {
  if (!selectedMatch) return;
  const { roundIndex, matchIndex } = selectedMatch;
  const round = t.rounds?.[roundIndex];
  const match = round?.matches?.[matchIndex];
  if (!match || match.bye) return closeMatchDetails();
  const owner = canEditTournament();
  const referee = !owner && sessions.room?.role === 'referee' && !sessions.room.finished && sessions.room.canScore !== false &&
    sessions.room.assignments.includes(match.id) && !match.winnerId && !match.draw;
  $('#match-detail-title').textContent = round.isBronze ? 'Partido por el bronce' : round.name || 'Partido';

  function commitScore() {
    bracketAnimation = { matchIds: new Set([match.id]), champion: !!TournamentBracket.championOf(t) };
    save(t);
    renderBracket(t);
    renderMatchDetails(t);
  }

  async function correct(kind, value) {
    const draft = structuredClone(t);
    if (!TournamentBracket.correctResult(draft, roundIndex, matchIndex, kind, value)) {
      toast('Marcador no válido para esta serie');
      return;
    }
    const affected = TournamentBracket.affectedRounds(t, roundIndex);
    const outcomeChanged = draft.rounds[roundIndex].matches[matchIndex].winnerId !== match.winnerId ||
      draft.rounds[roundIndex].matches[matchIndex].draw !== !!match.draw;
    if (affected.length && outcomeChanged) {
      const teams = new Map(t.teams.map(team => [team.id, team.name]));
      const games = affected.flatMap(item => item.matches.filter(game => !game.bye).map(game =>
        item.name + ' · ' + game.teamIds.map(id => teams.get(id) || 'Por decidir').join(' vs ') +
        (game.scores?.every(Number.isFinite) ? ' (' + game.scores.join('–') + ')' : '')));
      if (games.length && !confirm('Se recalculará el cuadro y se descartarán estos cruces y sus marcadores. ¿Continuar?\n\n' +
        games.join('\n'))) return;
    }
    if(affected.length && outcomeChanged) {
      const revision=t.rev, rounds=t.rounds;
      try { await TournamentLibrary.checkpoint(t); } catch { return toast('No se pudo conservar el cuadro antes de corregirlo.'); }
      if(active()!==t || t.rev!==revision || t.rounds!==rounds)return toast('El torneo cambió. Vuelve a revisar la corrección.');
    }
    t.rounds = draft.rounds;
    TournamentBracket.updateRecords(t);
    commitScore();
  }

  TournamentBracket.renderMatchDetails(t, roundIndex, matchIndex, {
    root: $('#match-detail-content'), escapeHtml, cleanTag: BrawlStarsData.cleanTag,
    api: BrawlStarsData, apiConfigured: true, trackingError: t.trackingError, canCorrect: owner,
    onBestOfSaved: owner ? value => {
      if (TournamentBracket.setMatchBestOf(t, roundIndex, matchIndex, value)) {
        save(t);
        if (currentPage === 'bracket') renderBracket(t);
        renderMatchDetails(t);
      } else toast('La serie quedó fijada al iniciar este enfrentamiento');
    } : undefined,
    onApiStart: owner ? (mode, map) => {
      if (match.apiStartedAt || !t.startedAt) return;
      const apiRosters = match.teamIds.map(id => BrawlStarsData.roster(
        (t.teams.find(team => team.id === id)?.playerTags || []).map(tag => ({ tag }))
      ));
      if (apiRosters.some(value => !value)) {
        toast('Completa los tags de ambos equipos antes de seguir este cruce');
        return;
      }
      Object.assign(match, { playedBestOf: TournamentBracket.effectiveBestOf(t, round, match),
        apiStartedAt: new Date().toISOString(), apiRosters, apiMode: mode.trim(), apiMap: map.trim() });
      save(t);
      renderMatchDetails(t);
      void pollTrackedPlayers(t);
    } : undefined,
    onApiConfirm: referee ? key => sessions.result(match.id, null, null, key) : owner ? key => {
      if (TournamentBracket.recordApiBattle(t, roundIndex, matchIndex, key, BrawlStarsData)) {
        save(t);
        renderMatchDetails(t);
        toast('Partida contabilizada');
      }
    } : undefined,
    onWinnerSelected: owner ? winnerId => {
      correct('winner', winnerId);
    } : undefined,
    onWinnerCleared: owner ? () => {
      correct('clear');
    } : undefined,
    onScoreSaved: owner || referee ? (first, second) => {
      if (referee) {
        const draft = structuredClone(t);
        if (!TournamentBracket.setScore(draft, roundIndex, matchIndex, first, second) ||
            !TournamentBracket.matchDecided(draft.rounds[roundIndex].matches[matchIndex], TournamentBracket.allowsDraw(t, round))) {
          toast('Introduce un marcador final válido para esta serie');
          return;
        }
        sessions.result(match.id, Number(first), Number(second), null);
      } else correct('score', [first, second]);
    } : undefined
  });
  TournamentOptions.schedule(t,round,match,$('#match-detail-content'),owner,save,toast);
}

function openMatchDetails(t, roundIndex, matchIndex) {
  selectedMatch = { roundIndex, matchIndex };
  renderMatchDetails(t);
  $('#match-detail-modal').classList.remove('hidden');
  $('#close-match-modal').focus();
  void pollTrackedPlayers(t);
}

function closeMatchDetails() {
  selectedMatch = null;
  $('#match-detail-modal').classList.add('hidden');
}

function closeActiveTournament() {
  clearInterval(trackingTimer);
  activeId = null;
  sharedTournament = null;
  closeMatchDetails();
  closeTeamModal();
  currentPage = 'home';
  if (isSimulating()) {
    simulationReturnPage = null;
    return;
  }
  show('home');
  renderHome();
}

function loadSharedRoom(next, first) {
  const updated = normalizeTournament(next.state);
  if (!updated) {
    toast('Los datos de la sesión no son válidos.');
    return;
  }
  const previous = sharedTournament;
  sharedTournament = updated;
  if (!first && isSimulating()) return;
  if (first) {
    closeMatchDetails();
    closeTeamModal();
    openTournament(updated.id);
  } else {
    const oldMatches = new Map((previous?.rounds || []).flatMap(round =>
      round.matches.map(match => [match.id, JSON.stringify(match.scores)])));
    const changed = updated.rounds.flatMap(round => round.matches)
      .filter(match => oldMatches.has(match.id) && oldMatches.get(match.id) !== JSON.stringify(match.scores));
    bracketAnimation = {
      matchIds: new Set(changed.map(match => match.id)),
      newFrom: previous?.rounds?.length ?? Infinity,
      champion: !!TournamentBracket.championOf(updated) && !TournamentBracket.championOf(previous || updated)
    };
    const previousArea = $('#bracket-area');
    const previousScroll = previousArea ? { left: previousArea.scrollLeft, top: previousArea.scrollTop } : null;
    const matchId = selectedMatch && previous?.rounds[selectedMatch.roundIndex]?.matches[selectedMatch.matchIndex]?.id;
    const sameMatch = matchId && updated.rounds[selectedMatch.roundIndex]?.matches[selectedMatch.matchIndex]?.id === matchId;
    $('#active-name').textContent = updated.name;
    renderPage(currentPage);
    if (previousScroll && bracketZoomMode() !== 'fit') $('#bracket-area')?.scrollTo(previousScroll);
    if (sameMatch) renderMatchDetails(updated);
    else if (selectedMatch) closeMatchDetails();
    if (previous?.trackingEnabled !== updated.trackingEnabled || next.finished) startTracking(updated);
  }
  $$('[data-page="teams"], [data-page="options"], [data-page="player-search"], [data-page="test-result"]')
    .forEach(button => button.classList.toggle('hidden', !canEditTournament()));
  const manage = $('#manage-sessions');
  manage.classList.toggle('hidden', next.role !== 'owner');
  manage.textContent = 'Códigos de árbitro';
}

const sessions = TournamentSessions.mount({
  escapeHtml, toast, onRoom: loadSharedRoom, onLeave: closeActiveTournament,
  onBusy(busy) {
    $('#tournament').inert = busy;
    $('#team-modal').inert = busy;
    $('#match-detail-modal').inert = busy;
    if (!busy && active()) void pollTrackedPlayers(active());
  }
});

$('#pending-changes').onclick = () => sessions.reviewChanges().catch(error=>toast(error.message));
$('#join-session').onclick = () => sessions.showJoin();
$('#open-sessions').onclick = () => sessions.library();
$('#manage-sessions').onclick = () => {
  menu.classList.add('hidden');
  if (sharedTournament) sessions.manage();
  else sessions.prepare(active);
};
$('#tournament-home').onclick = () => sharedTournament ? sessions.leave() : closeActiveTournament();

function showSimulationMatch(roundIndex, matchIndex) {
  const round = simulation.rounds[roundIndex];
  $('#match-detail-title').textContent = round.name;
  TournamentBracket.renderMatchDetails(simulation, roundIndex, matchIndex, {
    root: $('#match-detail-content'), escapeHtml,
    onBestOfSaved(value) {
      if (TournamentBracket.setMatchBestOf(simulation, roundIndex, matchIndex, value)) {
        storeSimulation();
        showSimulationMatch(roundIndex, matchIndex);
      }
    },
    onScoreSaved(first, second) {
      if (!TournamentBracket.setScore(simulation, roundIndex, matchIndex, first, second)) {
        toast('Marcador no válido para esta serie');
        return;
      }
      storeSimulation({ matchIds: new Set([round.matches[matchIndex].id]), champion: !!TournamentBracket.championOf(simulation) });
      showSimulationMatch(roundIndex, matchIndex);
    }
  });
  $('#match-detail-modal').classList.remove('hidden');
  $('#close-match-modal').focus();
}

function renderSimulation(animation) {
  const controls = $('#simulation-controls');
  controls.classList.toggle('hidden', !simulation);
  const area = $('#simulation-bracket');
  if (!simulation) {
    area.replaceChildren();
    $('#simulation-standings').replaceChildren();
    return;
  }
  const scroll = area.scrollLeft;
  TournamentBracket.render(simulation, area, {
    escapeHtml, toast, animation, openMatch: showSimulationMatch,
    save: () => writeStored(TournamentSimulation.STORAGE, { tournament: simulation, seed: simulationSeed }), onUpdate: renderSimulation,
    onRoundBestOf(index, value) {
      if (TournamentBracket.setRoundBestOf(simulation, index, value)) storeSimulation();
    }
  });
  area.scrollLeft = scroll;
  $('#simulation-standings').innerHTML = '<div class="table-wrap"><table class="ranking"><caption>Clasificación de la simulación</caption>' +
    '<thead><tr><th>Equipo</th><th>Puntos</th><th>Victorias</th><th>Empates</th><th>Derrotas</th></tr></thead><tbody>' +
    TournamentBracket.rankTeams(simulation).map(team => `<tr><td>${escapeHtml(team.name)}</td><td>${team.points}</td>
      <td>${team.wins}</td><td>${team.draws}</td><td>${team.losses}</td></tr>`).join('') + '</tbody></table></div>';
}

function storeSimulation(animation) {
  if (!writeStored(TournamentSimulation.STORAGE, { tournament: simulation, seed: simulationSeed })) {
    toast('No se pudo guardar la simulación.');
  }
  renderSimulation(animation);
}

let simulationSeed = null;
let simulationReturnPage = null;
function isSimulating() {
  return !$('#simulation-screen').classList.contains('hidden');
}
function setSimulationFields() {
  $('#simulation-format').innerHTML = Object.entries(TournamentBracket.FORMATS).map(
    ([key, label]) => `<option value="${key}">${escapeHtml(label)}</option>`
  ).join('');
  $('#simulation-bo').innerHTML = TournamentBracket.bestOfOptions(simulation?.scoring.bestOf);
  if (simulation) {
    $('#simulation-count').value = simulation.teams.length;
    $('#simulation-format').value = simulation.format;
  }
}
$('#open-simulation').onclick = () => {
  const saved = readStored(TournamentSimulation.STORAGE).value;
  simulationReturnPage = null;
  simulation = normalizeTournament(saved?.tournament || saved);
  simulationSeed = normalizeTournament(saved?.seed);
  if (!simulationSeed && simulation) {
    simulationSeed = TournamentSimulation.copy(simulation);
    TournamentBracket.prepareRounds(simulationSeed);
  }
  setSimulationFields();
  show('simulation');
  renderSimulation();
};
$('#close-simulation').onclick = () => {
  closeMatchDetails();
  const t = active();
  if (simulationReturnPage && t) {
    show('tournament');
    $('#active-name').textContent = t.name;
    renderPage(simulationReturnPage);
    startTracking(t);
    return;
  }
  show('home');
  renderHome();
};
$('#simulation-form').onsubmit = event => {
  event.preventDefault();
  try {
    simulation = TournamentSimulation.create(Number($('#simulation-count').value), $('#simulation-format').value, $('#simulation-bo').value);
    simulationSeed = structuredClone(simulation);
    storeSimulation({ newFrom: 0 });
  } catch (error) {
    toast(error.message);
  }
};
$('#simulation-controls').onclick = event => {
  const action = event.target.closest('[data-simulate]')?.dataset.simulate;
  if (!action || !simulation) return;
  const previousRounds = simulation.rounds.length;
  const previousScores = new Map(simulation.rounds.flatMap(round => round.matches)
    .map(match => [match.id, JSON.stringify(match.scores)]));
  const previousChampion = TournamentBracket.championOf(simulation);
  if (action === 'reset') simulation = structuredClone(simulationSeed || simulation);
  else {
    try {
      TournamentSimulation.play(simulation, action);
    } catch (error) {
      toast(error.message);
    }
  }
  const changed = simulation.rounds.flatMap(round => round.matches)
    .filter(match => previousScores.has(match.id) && previousScores.get(match.id) !== JSON.stringify(match.scores));
  storeSimulation({ newFrom: action === 'reset' ? 0 : previousRounds,
    matchIds: new Set(changed.map(match => match.id)), champion: !previousChampion && !!TournamentBracket.championOf(simulation) });
};
$$('.tab').forEach(tab=>tab.onclick=()=>{ $$('.tab').forEach(x=>x.classList.toggle('active',x===tab));closeMatchDetails();renderPage(tab.dataset.view)});document.addEventListener('click',e=>{if(e.target.closest('#import-background'))$('#background-file').click()});$('#background-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{await saveBackground(file);applyBackground(file);toast('Fondo actualizado · desenfoque 5%')}catch(error){toast('No se pudo guardar el archivo en este navegador')}e.target.value=''};$('#open-menu').onclick=()=>menu.classList.remove('hidden');$('#close-menu').onclick=()=>menu.classList.add('hidden');menu.onclick=e=>{const b=e.target.closest('[data-page]');if(!b)return;menu.classList.add('hidden');closeMatchDetails();$$('.tab').forEach(x=>x.classList.remove('active'));renderPage(b.dataset.page)};document.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.classList.add('hidden');closeTeamModal();closeDeleteModal();closeMatchDetails()}});tournaments=loadTournaments();['#team-modal','#match-detail-modal','#delete-modal'].forEach(selector=>{const modal=$(selector);if(modal)modal.addEventListener('keydown',event=>{if(!modal.classList.contains('hidden'))trapModalFocus(modal,event)})});window.addEventListener('storage',event=>{if(!event.key||event.key===TOURNAMENTS_INDEX_KEY||event.key.startsWith(TOURNAMENT_KEY_PREFIX))scheduleStorageSync()});const resultView = $('#main-view');
if (typeof ResizeObserver === 'function') {
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (width === lastWidth) return;
    lastWidth = width;
    fitResultLabels(resultView);
  }).observe(resultView);
}
restoreBackground();renderHome();
const invitation = window.location?.hash.match(/^#sesion=([A-Za-z0-9]{6})$/);
if (invitation) {
  history.replaceState(null, '', location.pathname + location.search);
  sessions.showJoin(invitation[1]);
} else if (window.location) sessions.resume();
})();

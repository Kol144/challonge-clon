/* IndexedDB holds recovery copies independently of the live tournament. */
(() => {
  'use strict';
  let connection;
  function database() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const open = indexedDB.open('bracket-brawl-library', 2);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('entries')) open.result.createObjectStore('entries', { keyPath: 'key' }).createIndex('group','group');
        if (!open.result.objectStoreNames.contains('pending')) open.result.createObjectStore('pending', { keyPath: 'key' }).createIndex('subject','subject');
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        open.result.onversionchange = () => { open.result.close(); connection = null; };
        resolve(open.result);
      };
    }).catch(error => { connection = null; throw error; });
    return connection;
  }
  async function transaction(mode, action, name = 'entries') {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const request = action(tx.objectStore(name));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error || new Error('No se pudo guardar la copia.'));
    });
  }
  const entries = () => transaction('readonly', store => store.getAll());
  const update = record => transaction('readwrite',store=>store.put(record));
  const dropTrash = cutoff => transaction('readwrite',store=>{
    const scan=store.openCursor();
    scan.onsuccess=()=>{ const cursor=scan.result; if(!cursor)return;
      if(cursor.value.kind==='trash' && cursor.value.at<=cutoff)cursor.delete();cursor.continue(); };
  });
  const remove = key => transaction('readwrite', store => store.delete(key));
  function checkpoint(tournament, kind = 'backup') {
    const data = TournamentData.portable(tournament);
    const group = kind + ':' + data.id;
    const record = { key: crypto.randomUUID(), group, kind, at: Date.now(), data };
    return transaction('readwrite', store => {
      store.put(record);
      if (kind !== 'backup') return;
      const request = store.index('group').getAll(group);
      request.onsuccess = () => {
        for (const old of request.result.sort((a,b) => b.at - a.at).slice(5)) store.delete(old.key);
      };
    });
  }
  function encode(tournament) {
    return JSON.stringify({ schema: 'bracket-brawl', version: 1, tournament: TournamentData.portable(tournament) }, null, 2);
  }
  function decode(text) {
    if (text.length > 24 * 1024 * 1024) throw new Error('La copia supera los 24 MB.');
    let envelope;
    try { envelope = JSON.parse(text); } catch { throw new Error('El archivo JSON está dañado.'); }
    if (envelope && !envelope.schema && !envelope.version && Array.isArray(envelope.rounds)) return TournamentData.portable(envelope);
    if (envelope?.schema !== 'bracket-brawl' || envelope.version !== 1) throw new Error('Versión de copia incompatible.');
    return TournamentData.portable(envelope.tournament);
  }
  const pending = {
    put: entry => transaction('readwrite',store => store.put(entry),'pending'),
    list: subject => transaction('readonly',store => store.index('subject').getAll(subject),'pending'),
    remove: key => transaction('readwrite',store => store.delete(key),'pending')
  };
  globalThis.TournamentLibrary = { pending, entries, remove, update, dropTrash, checkpoint, encode, decode };
})();

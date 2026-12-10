/* IndexedDB holds recovery copies independently of the live tournament. */
(() => {
  'use strict';
  let connection;
  function database() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const open = indexedDB.open('bracket-brawl-library', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('entries', { keyPath: 'key' }).createIndex('group','group');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        open.result.onversionchange = () => { open.result.close(); connection = null; };
        resolve(open.result);
      };
    }).catch(error => { connection = null; throw error; });
    return connection;
  }
  async function transaction(mode, action) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('entries', mode);
      const request = action(tx.objectStore('entries'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error || new Error('No se pudo guardar la copia.'));
    });
  }
  const entries = () => transaction('readonly', store => store.getAll());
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
    if (envelope?.schema !== 'bracket-brawl' || envelope.version !== 1) throw new Error('Versión de copia incompatible.');
    return TournamentData.portable(envelope.tournament);
  }
  globalThis.TournamentLibrary = { entries, remove, checkpoint, encode, decode };
})();

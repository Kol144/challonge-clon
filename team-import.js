(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TeamImport = api;
})(globalThis, function () {
  'use strict';
  const maxBytes = 2 * 1024 * 1024;
  const headerKey = value => String(value ?? '').replace(/^\uFEFF/, '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

  function sheetsCsvUrl(value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.host !== 'docs.google.com' || url.username || url.password) {
      throw new Error('Introduce un enlace de Google Sheets.');
    }
    const match = /^\/spreadsheets\/d\/(e\/)?([\w-]+)(?:\/|$)/.exec(url.pathname);
    if (!match) throw new Error('Introduce un enlace de una hoja de Google Sheets.');
    const gid = url.searchParams.get('gid') || new URLSearchParams(url.hash.slice(1)).get('gid') || '0';
    if (!/^\d+$/.test(gid)) throw new Error('La pestaña seleccionada no es válida.');
    const base = 'https://docs.google.com/spreadsheets/d/';
    return match[1] ? base + 'e/' + match[2] + '/pub?output=csv&gid=' + gid + '&single=true'
      : base + match[2] + '/gviz/tq?tqx=out%3Acsv&gid=' + gid + '&headers=1';
  }

  function parseRows(rows, { cleanTag, existingTeams = [] }) {
    const headerIndex = rows.findIndex(row => row.some(cell => String(cell ?? '').trim()));
    const head = (rows[headerIndex] || []).map(headerKey);
    const teamCol = head.findIndex(cell => ['equipo', 'nombreequipo', 'nombredelequipo', 'team', 'teamname'].includes(cell));
    const playerCol = head.findIndex(cell => ['jugador', 'nombre', 'nombrejugador', 'nombredeljugador', 'player', 'playername', 'nickname'].includes(cell));
    const tagCol = head.findIndex(cell => ['tag', 'tagjugador', 'tagdeljugador', 'playertag', 'brawlstarstag'].includes(cell));
    if (teamCol < 0 || playerCol < 0) throw new Error('La primera fila debe incluir las columnas Equipo y Jugador. La columna Tag es opcional.');
    const teamKey = value => value.trim().toLocaleLowerCase('es');
    const text = value => String(value ?? '').trim();
    const existing = new Set(existingTeams.map(team => teamKey(team.name)));
    const tags = new Set(existingTeams.flatMap(team => team.playerTags || [])
      .map(value => { try { return cleanTag(value); } catch { return ''; } }).filter(Boolean));
    const teams = new Map();
    for (let i = headerIndex + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row.some(cell => text(cell))) continue;
      const name = text(row[teamCol]), player = text(row[playerCol]), inputTag = text(row[tagCol]);
      if (!name || !player || name.length > 40 || player.length > 40) {
        throw new Error('Fila ' + (i + 1) + ': indica un equipo y un jugador de hasta 40 caracteres.');
      }
      const key = teamKey(name);
      if (existing.has(key)) throw new Error('Fila ' + (i + 1) + ': el equipo «' + name + '» ya existe en este torneo.');
      let tag = '';
      if (inputTag) {
        let cleaned;
        try { cleaned = cleanTag(inputTag); }
        catch { throw new Error('Fila ' + (i + 1) + ': tag de jugador inválido.'); }
        if (tags.has(cleaned)) throw new Error('Fila ' + (i + 1) + ': el tag #' + cleaned + ' está repetido.');
        tags.add(cleaned);
        tag = '#' + cleaned;
      }
      if (!teams.has(key)) teams.set(key, { name, players: [], playerTags: [], playerApiNames: [] });
      const team = teams.get(key);
      if (team.players.length >= 3) throw new Error('Fila ' + (i + 1) + ': cada equipo admite hasta 3 jugadores.');
      team.players.push(player);
      team.playerTags.push(tag);
      team.playerApiNames.push('');
    }
    if (!teams.size) throw new Error('La hoja está vacía.');
    if (teams.size + existingTeams.length > 512) throw new Error('El torneo admite hasta 512 equipos.');
    return [...teams.values()];
  }

  let readerPromise;
  function sheetReader() {
    if (!readerPromise) readerPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './assets/vendor/xlsx-0.20.3.min.js';
      script.integrity = 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT';
      script.crossOrigin = 'anonymous';
      script.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('No se pudo cargar el lector de hojas.'));
      script.onerror = () => reject(new Error('No se pudo cargar el lector de hojas.'));
      document.head.append(script);
    }).catch(error => { readerPromise = null; throw error; });
    return readerPromise;
  }

  async function fetchSheet(link) {
    const url = sheetsCsvUrl(link);
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(12000) });
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
      throw new Error('Google no devolvió la hoja. Comparte o publica la pestaña, o descarga el archivo e impórtalo aquí.');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0, csv = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return csv + decoder.decode();
        bytes += value.byteLength;
        if (bytes > maxBytes) { await reader.cancel(); throw new Error('La hoja supera los 2 MB.'); }
        csv += decoder.decode(value, { stream: true });
      }
    } finally { reader.releaseLock(); }
  }

  async function readRows(file, link) {
    if (file && link) throw new Error('Elige un archivo o un enlace.');
    if (!file && !link) throw new Error('Selecciona un archivo o introduce un enlace.');
    if (file?.size > maxBytes) throw new Error('El archivo supera los 2 MB.');
    if (file && !/\.(xlsx|xls|ods|csv)$/i.test(file.name)) throw new Error('Usa un archivo XLSX, XLS, ODS o CSV.');
    const content = file ? await file.arrayBuffer() : await fetchSheet(link).catch(error => {
      if (error instanceof TypeError || error.name === 'TimeoutError') {
        throw new Error('No se pudo leer el enlace. Si la hoja es privada, descárgala e importa el archivo.');
      }
      throw error;
    });
    const XLSX = await sheetReader();
    const book = XLSX.read(content, { raw: true, sheets: 0, sheetRows: 1550 });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet) throw new Error('El archivo no contiene ninguna hoja.');
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    if (range.e.c >= 256 || range.e.r >= 1549 || range.e.r < range.s.r) throw new Error('Las dimensiones de la hoja son demasiado grandes.');
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: true });
    if (rows.length >= 1550) throw new Error('La hoja contiene demasiadas filas.');
    return rows;
  }

  return { readRows, parseRows, sheetsCsvUrl };
});

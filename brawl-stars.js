/* Data-only Brawl Stars adapter. It intentionally does not alter the UI. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BrawlStarsData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  function cleanTag(tag) {
    if (typeof tag !== 'string') throw new TypeError('El tag del jugador debe ser texto.');
    const value = tag.trim().replace(/^#/, '').toUpperCase();
    if (!value || !/^[0289PYLQGRJCUV]{1,20}$/.test(value)) throw new TypeError('El tag de jugador no tiene un formato válido.');
    return value;
  }

  function normalizePlayer(player, starTag, starName) {
    const tag = typeof player?.tag === 'string' ? player.tag : null;
    const playerTag = tag ? tag.replace(/^#/, '').toUpperCase() : null;
    const isStarPlayer = !!starTag && !!playerTag && playerTag === starTag;
    return {
      name: typeof player?.name === 'string' ? player.name : null,
      tag,
      brawler: typeof player?.brawler?.name === 'string' ? player.brawler.name : null,
      brawlerId: Number.isFinite(player?.brawler?.id) ? player.brawler.id : null,
      brawlerPower: Number.isFinite(player?.brawler?.power) ? player.brawler.power : null,
      brawlerTrophies: Number.isFinite(player?.brawler?.trophies) ? player.brawler.trophies : null,
      isStarPlayer,
      dataAvailable: { name: typeof player?.name === 'string', tag: !!tag, brawler: typeof player?.brawler?.name === 'string' }
    };
  }

  function scorePair(value) {
    return Array.isArray(value) && value.length === 2 &&
      value.every(score => Number.isSafeInteger(score) && score >= 0) ? [...value] : null;
  }

  function seriesResult(scores, bestOf) {
    const pair = scorePair(scores);
    return pair && [3, 5].includes(bestOf) && Math.max(...pair) <= (bestOf + 1) / 2
      ? { scores: pair, bestOf } : null;
  }

  function normalizeBattleLog(payload) {
    const items = Array.isArray(payload) ? payload : payload?.items;
    if (!Array.isArray(items)) throw new TypeError('La respuesta del historial no contiene una lista de partidas.');
    return items.map((entry) => {
      const battle = entry?.battle && typeof entry.battle === 'object' ? entry.battle : {};
      const event = entry?.event && typeof entry.event === 'object' ? entry.event : {};
      const star = battle.starPlayer && typeof battle.starPlayer === 'object' ? battle.starPlayer : null;
      const starTag = typeof star?.tag === 'string' ? star.tag.replace(/^#/, '').toUpperCase() : null;
      const teams = Array.isArray(battle.teams) ? battle.teams : [];
      const groups = teams.length ? teams.filter(Array.isArray) : (Array.isArray(battle.players) ? [battle.players] : []);
      const normalizedTeams = groups.map(group => group.filter(p => p && typeof p === 'object').map(p => normalizePlayer(p, starTag, star?.name ?? null)));
      const participants = normalizedTeams.flat();
      // Prefer the official tag. If it is absent, use an exact name only when it
      // identifies one participant uniquely; never guess between duplicate names.
      if (star && !starTag && typeof star.name === 'string') {
        const matchingParticipants = participants.filter(p => p.name === star.name);
        if (matchingParticipants.length === 1) matchingParticipants[0].isStarPlayer = true;
      }
      const starPlayer = star ? {
        name: typeof star.name === 'string' ? star.name : null,
        tag: typeof star.tag === 'string' ? star.tag : null,
        available: true
      } : { name: null, tag: null, available: false };
      return {
        battleTime: typeof entry?.battleTime === 'string' ? entry.battleTime : null,
        result: typeof battle.result === 'string' ? battle.result : null,
        goals: scorePair(battle.goals) || scorePair(battle.teamGoals),
        series: seriesResult(battle.series?.scores ?? battle.series?.score ?? battle.seriesScore ?? battle.seriesScores,
          battle.series?.bestOf ?? battle.bestOf),
        type: typeof battle.type === 'string' ? battle.type : null,
        trophyChange: Number.isFinite(battle.trophyChange) ? battle.trophyChange : null,
        duration: Number.isFinite(battle.duration) ? battle.duration : null,
        rank: Number.isFinite(battle.rank) ? battle.rank : null,
        mode: typeof battle.mode === 'string' ? battle.mode : (typeof event.mode === 'string' ? event.mode : null),
        modeId: Number.isFinite(Number(event.modeId)) && Number(event.modeId) > 0 ? Number(event.modeId) : null,
        map: typeof event.map === 'string' ? event.map : null,
        starPlayer,
      teams: teams.length ? normalizedTeams : [],
        participants,
        dataAvailable: {
          battleTime: typeof entry?.battleTime === 'string',
          result: typeof battle.result === 'string',
          mode: typeof battle.mode === 'string' || typeof event.mode === 'string',
          map: typeof event.map === 'string',
          starPlayer: !!star,
          teams: teams.length > 0
        }
      };
    });
  }

  function battleTime(value) {
    if (typeof value !== 'string') return NaN;
    const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\.\d{1,3})?Z$/.exec(value);
    return Date.parse(compact ? `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}${compact[7] || ''}Z` : value);
  }

  function roster(players) {
    try { return players.map(player => cleanTag(player.tag)).sort().join(','); }
    catch { return ''; }
  }

  function battleKey(battle) {
    const time = battleTime(battle.battleTime);
    const groups = (battle.teams || []).map(roster).sort();
    if (!Number.isFinite(time) || groups.length < 2 || groups.some(group => !group)) return null;
    const flat = groups.join(',').split(',');
    if (new Set(flat).size !== flat.length) return null;
    return [time, ...groups].join('|');
  }

  function battleReports(battle) {
    const reports = battle.reports || [];
    return reports.length ? reports : battle.playerTag ? [{ tag: battle.playerTag, result: battle.result }] : [];
  }

  function mergeBattles(items, limit = 300) {
    const byKey = new Map();
    for (const battle of items) {
      const time = battleTime(battle.battleTime);
      if (!Number.isFinite(time)) continue;
      const key = battleKey(battle) || 'partial|' + time + '|' + (battle.playerTag || roster(battle.participants || []));
      const prior = byKey.get(key);
      const reports = [...new Map([...battleReports(prior || {}), ...battleReports(battle)]
        .filter(report => report.tag).map(report => [report.tag, report])).values()];
      // Keep scores aligned to the same team order as the retained rosters.
      const reversed = prior && prior.teams?.length === 2 && battle.teams?.length === 2 &&
        roster(prior.teams[0]) === roster(battle.teams[1]);
      const aligned = scores => reversed && scores ? [...scores].reverse() : scores;
      byKey.set(key, { ...battle, ...prior,
        goals: prior?.goals ?? aligned(battle.goals),
        series: prior?.series ?? (battle.series ? { ...battle.series, scores: aligned(battle.series.scores) } : null),
        mode: prior?.mode || battle.mode, map: prior?.map || battle.map,
        starPlayer: prior?.starPlayer?.available ? prior.starPlayer : battle.starPlayer,
        reports
      });
    }
    return [...byKey.values()].sort((a, b) => battleTime(b.battleTime) - battleTime(a.battleTime)).slice(0, limit);
  }

  function formatBattleTime(value) {
    const time = battleTime(value);
    return Number.isFinite(time) ? new Date(time).toLocaleString('es-ES') : '—';
  }

  function summarizeBattles(items, tags, wholeTeam = false) {
    const wanted = new Set(tags.map(cleanTag));
    const stats = { games: 0, wins: 0, losses: 0, draws: 0, unknown: 0, stars: 0,
      modes: new Map(), maps: new Map(), brawlers: new Map() };
    const tally = (map, key) => {
      if (key) map.set(key, (map.get(key) || 0) + 1);
    };
    for (const battle of mergeBattles(items, Infinity)) {
      const matchTag = tag => {
        try { return wanted.has(cleanTag(tag)); } catch { return false; }
      };
      const players = battle.participants || battle.teams?.flat() || [];
      const members = players.filter(player => matchTag(player.tag));
      if (!members.length) continue;
      if (wholeTeam && !battle.teams?.some(side => side.length === wanted.size && side.every(player => matchTag(player.tag)))) continue;
      const outcomes = new Set(battleReports(battle).filter(report => matchTag(report.tag))
        .map(report => report.result).filter(result => ['victory', 'defeat', 'draw'].includes(result)));
      const result = outcomes.size === 1 ? outcomes.values().next().value : null;
      stats.games++;
      if (result === 'victory') stats.wins++;
      else if (result === 'defeat') stats.losses++;
      else if (result === 'draw') stats.draws++;
      else stats.unknown++;
      tally(stats.modes, battle.mode);
      tally(stats.maps, battle.map);
      if (members.some(player => player.isStarPlayer)) stats.stars++;
      for (const { brawler } of members) {
        if (!brawler) continue;
        const row = stats.brawlers.get(brawler) || { picks: 0, known: 0, wins: 0 };
        row.picks++;
        if (result) row.known++;
        if (result === 'victory') row.wins++;
        stats.brawlers.set(brawler, row);
      }
    }
    return stats;
  }

  function requireTransport(options) {
    if (typeof options?.request === 'function') return options.request;
    if (root.BrawlConnection) return root.BrawlConnection.request;
    throw new Error('La conexión con Brawl Stars no está disponible.');
  }

  async function loadPlayer(tag, options) {
    const normalizedTag = cleanTag(tag);
    const body = await requireTransport(options)(normalizedTag, 'profile');
    if (typeof body?.name !== 'string' || !body.name.trim()) throw new Error('La API no devolvió el nombre del jugador.');
    return { ...body, tag: body.tag || `#${normalizedTag}`, name: body.name.trim() };
  }

  async function loadPlayerBattleLog(tag, options) {
    const normalizedTag = cleanTag(tag);
    const body = await requireTransport(options)(normalizedTag, 'battlelog');
    const battles = normalizeBattleLog(body);
    if (typeof options?.onData === 'function') options.onData(battles);
    if (typeof root?.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
      root.dispatchEvent(new root.CustomEvent('brawlstars:battlelog', { detail: { playerTag: `#${normalizedTag}`, battles } }));
    }
    return battles;
  }

  return { summarizeBattles, cleanTag, scorePair, seriesResult, normalizeBattleLog, loadPlayer, loadPlayerBattleLog, battleTime, battleKey, battleReports, mergeBattles, formatBattleTime, roster };
});

// Versioned tournament data shared by the library, imports and local recovery.
(() => {
  'use strict';
  const MAX_STORED_BATTLES = 120,
    MAX_TEAM_PLAYERS = 6;
  function newId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      try {
        return crypto.randomUUID();
      } catch (error) {}
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function normalizeString(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }
  function normalizeTeam(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const name = normalizeString(raw.name, 40);
    if (!name) return null;
    const players = Array.isArray(raw.players)
      ? raw.players.map((player) => normalizeString(player, 40)).slice(0, MAX_TEAM_PLAYERS)
      : [];
    const playerTags = Array.isArray(raw.playerTags)
      ? raw.playerTags.map((tag) => normalizeString(tag, 21)).slice(0, MAX_TEAM_PLAYERS)
      : [];
    return {
      id: normalizeString(raw.id, 64) || newId(),
      name,
      players,
      playerTags,
      playerApiNames: Array.isArray(raw.playerApiNames)
        ? raw.playerApiNames.map((value) => normalizeString(value, 40)).slice(0, MAX_TEAM_PLAYERS)
        : [],
      wins: Number.isFinite(raw.wins) ? Math.max(0, Math.floor(raw.wins)) : 0,
      losses: Number.isFinite(raw.losses) ? Math.max(0, Math.floor(raw.losses)) : 0,
      points: Number.isFinite(raw.points) ? Math.max(0, Math.floor(raw.points)) : 0,
    };
  }
  function normalizePlayer(raw) {
    return {
      name: normalizeString(raw.name, 40) || null,
      tag: normalizeString(raw.tag, 20) || null,
      brawler: normalizeString(raw.brawler, 40) || null,
      brawlerId: Number.isFinite(raw.brawlerId) ? raw.brawlerId : null,
      brawlerPower: Number.isFinite(raw.brawlerPower) ? raw.brawlerPower : null,
      brawlerTrophies: Number.isFinite(raw.brawlerTrophies) ? raw.brawlerTrophies : null,
      isStarPlayer: !!raw.isStarPlayer,
      iconId: Number.isFinite(Number(raw.iconId)) && Number(raw.iconId) > 0 ? Number(raw.iconId) : null,
    };
  }
  function normalizeBattle(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const teams = (Array.isArray(raw.teams) ? raw.teams : [])
      .filter(Array.isArray)
      .map((group) => group.filter((player) => player && typeof player === 'object').map(normalizePlayer))
      .filter((group) => group.length);
    const participants = teams.length
      ? teams.flat()
      : Array.isArray(raw.participants)
        ? raw.participants.filter((player) => player && typeof player === 'object').map(normalizePlayer)
        : [];
    return {
      battleTime: normalizeString(raw.battleTime, 40) || null,
      result: normalizeString(raw.result, 20) || null,
      type: normalizeString(raw.type, 20) || null,
      goals: BrawlStarsData.scorePair(raw.goals),
      series: BrawlStarsData.seriesResult(raw.series?.scores, raw.series?.bestOf),
      trophyChange: Number.isFinite(raw.trophyChange) ? raw.trophyChange : null,
      duration: Number.isFinite(raw.duration) ? raw.duration : null,
      rank: Number.isFinite(raw.rank) ? raw.rank : null,
      mode: normalizeString(raw.mode, 40) || null,
      modeId: Number.isFinite(raw.modeId) ? raw.modeId : null,
      map: normalizeString(raw.map, 60) || null,
      starPlayer:
        raw.starPlayer && typeof raw.starPlayer === 'object'
          ? {
              name: normalizeString(raw.starPlayer.name, 40) || null,
              tag: normalizeString(raw.starPlayer.tag, 20) || null,
              available: true,
            }
          : { name: null, tag: null, available: false },
      teams,
      participants,
      playerTag: normalizeString(raw.playerTag, 22) || null,
      reports: Array.isArray(raw.reports)
        ? raw.reports
            .slice(0, 12)
            .filter((report) => report && typeof report.tag === 'string')
            .map((report) => ({
              tag: normalizeString(report.tag, 22),
              result: normalizeString(report.result, 20) || null,
            }))
        : [],
    };
  }
  function normalizeMatch(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const first = normalizeString(Array.isArray(raw.teamIds) ? raw.teamIds[0] : '', 64),
      second = Array.isArray(raw.teamIds) && raw.teamIds[1] ? normalizeString(raw.teamIds[1], 64) : null;
    if (!first) return null;
    const teamIds = [first, second];
    return {
      id: normalizeString(raw.id, 64) || 'match-' + newId(),
      teamIds,
      schedule: raw.schedule && Number.isFinite(Date.parse(raw.schedule.start)) && Number.isInteger(raw.schedule.minutes) &&
        raw.schedule.minutes > 0 && raw.schedule.minutes <= 1440 ? { start:new Date(raw.schedule.start).toISOString(),
          minutes:raw.schedule.minutes, zone:normalizeString(raw.schedule.zone,80) } : undefined,
      resultHistory: Array.isArray(raw.resultHistory)
        ? raw.resultHistory
            .slice(-30)
            .filter((item) => item && Array.isArray(item.scores))
            .map((item) => ({
              scores: item.scores.slice(0, 2).map((value) => (Number.isFinite(value) ? value : null)),
              winnerId: teamIds.includes(item.winnerId) ? item.winnerId : null,
              draw: !!item.draw,
              at: normalizeString(item.at, 40),
            }))
        : [],
      bestOf: TournamentBracket.optionalBestOf(raw.bestOf),
      playedBestOf: TournamentBracket.optionalBestOf(raw.playedBestOf),
      scores:
        Array.isArray(raw.scores) && raw.scores.length === 2
          ? raw.scores.map((score) => (Number.isInteger(score) && score >= 0 ? score : null))
          : [null, null],
      winnerId: teamIds.includes(raw.winnerId) ? raw.winnerId : null,
      bye: !second && raw.bye === true,
      isBronze: !!raw.isBronze,
      draw: !!raw.draw,
      apiStartedAt: normalizeString(raw.apiStartedAt, 40) || null,
      apiRosters:
        Array.isArray(raw.apiRosters) && raw.apiRosters.length === 2
          ? raw.apiRosters.map((value) => normalizeString(value, 160))
          : null,
      apiMode: normalizeString(raw.apiMode, 40),
      apiMap: normalizeString(raw.apiMap, 60),
      apiGames: Array.isArray(raw.apiGames)
        ? raw.apiGames
            .slice(0, 30)
            .filter((game) => game && typeof game.key === 'string')
            .map((game) => ({
              key: normalizeString(game.key, 320),
              winnerId: teamIds.includes(game.winnerId) ? game.winnerId : null,
              battleTime: normalizeString(game.battleTime, 40),
              mode: normalizeString(game.mode, 40),
              map: normalizeString(game.map, 60),
            }))
        : [],
    };
  }
  function normalizeRound(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.matches)) return null;
    const matches = raw.matches.slice(0, 256).map(normalizeMatch).filter(Boolean);
    if (!matches.length) return null;
    const name = normalizeString(raw.name, 40) || 'RONDA';
    return {
      name,
      bestOf: TournamentBracket.optionalBestOf(raw.bestOf),
      format: normalizeString(raw.format, 30) || undefined,
      groupIndex: Number.isInteger(raw.groupIndex) ? raw.groupIndex : undefined,
      losersHandled: !!raw.losersHandled,
      requiresReset: !!raw.requiresReset,
      phase: normalizeString(raw.phase, 30) || undefined,
      bracket: normalizeString(raw.bracket, 30) || undefined,
      teamCount: Number.isFinite(raw.teamCount)
        ? Math.max(2, Math.floor(raw.teamCount))
        : Math.max(2, matches.length * 2),
      matches,
      seeded: true,
      pairingNote: normalizeString(raw.pairingNote,120) || undefined,
      isBronze: !!raw.isBronze || name === 'PARTIDO POR EL BRONCE',
      isFinal: !!raw.isFinal || name === 'GRAN FINAL',
    };
  }
  function pruneBattles(battles) {
    return BrawlStarsData.mergeBattles(Array.isArray(battles) ? battles : [], MAX_STORED_BATTLES);
  }
  function theme(input) {
    const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : null;
    const image = value => typeof value === 'string' && value.length < 240000 && /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value) ? value : null;
    return {primary:color(input?.primary),secondary:color(input?.secondary),
      cards:['rounded','outline'].includes(input?.cards)?input.cards:'standard', logo:image(input?.logo), background:image(input?.background)};
  }

  function normalizeTournament(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const name = normalizeString(raw.name, 48);
    if (!name) return null;
    const teams = Array.isArray(raw.teams) ? raw.teams.slice(0, 512).map(normalizeTeam).filter(Boolean) : [];
    let rounds = Array.isArray(raw.rounds)
      ? raw.rounds.slice(0, 512).map(normalizeRound).filter(Boolean)
      : [];
    const battles = Array.isArray(raw.apiBattles)
      ? raw.apiBattles.slice(0, 120).map(normalizeBattle).filter(Boolean)
      : [];
    if (raw.format === 'ffa') {
      const known = new Set(teams.map(team => team.id));
      rounds = (raw.rounds || []).slice(0,16).map((round,index) => ({name:'RONDA '+(index+1),format:'ffa',
        matches:(round.matches || []).map(m => {
          if (!Array.isArray(m.teamIds) || m.teamIds.length < 2 || m.teamIds.length > 16 || m.teamIds.some(id=>!known.has(id))) {
            throw new Error('Participantes Free For All inválidos.');
          }
          return {id:normalizeString(m.id,64),teamIds:[...m.teamIds],places:FreeForAll.validPlaces(m.places,m.teamIds.length)?[...m.places]:null};
        })
      }));
    }
    const normalized = {
      id: normalizeString(raw.id, 64) || newId(),
      name,
      createdAt:
        typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
          ? raw.createdAt
          : new Date().toISOString(),
      teams,
      rounds,
      format: TournamentBracket.normalizeFormat(raw.format),
      rules: CompetitionRules.rules(raw.rules),
      ...(raw.theme && {theme:theme(raw.theme)}),
      ...(raw.format === 'ffa' && {ffa:FreeForAll.config(raw.ffa)}),
      pairing: TournamentBracket.normalizePairing(raw.pairing, raw.format),
      scoring: TournamentBracket.normalizeScoring(raw.scoring),
      groups: Array.isArray(raw.groups)
        ? raw.groups
            .slice(0, 8)
            .filter((group) => group && Array.isArray(group.teamIds))
            .map((group) => ({
              name: normalizeString(group.name, 40),
              teamIds: group.teamIds.map((id) => normalizeString(id, 64)),
            }))
        : undefined,
      apiBattles: pruneBattles(battles),
      trackingEnabled: !!raw.trackingEnabled,
      startedAt: normalizeString(raw.startedAt, 40) || null,
      lastApiPollAt: Number.isFinite(raw.lastApiPollAt) ? raw.lastApiPollAt : 0,
      trackingError: normalizeString(raw.trackingError, 300) || null,
      rev: Number.isFinite(raw.rev) ? Math.max(0, Math.floor(raw.rev)) : 0,
    };
    TournamentBracket.restoreResults(normalized);
    return normalized;
  }
  function portable(raw) {
    const validId = (value) =>
      typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 64;
    const verify = (condition) => {
      if (!condition) throw new Error('El archivo contiene datos de torneo incompatibles.');
    };
    verify(
      raw && validId(raw.id) && typeof raw.name === 'string' && raw.name.trim() && raw.name.length <= 48,
    );
    verify(
      Array.isArray(raw.teams) &&
        raw.teams.length <= 512 &&
        Array.isArray(raw.rounds) &&
        raw.rounds.length <= 512,
    );
    const ids = new Set(),
      matches = new Set();
    for (const team of raw.teams) {
      verify(
        team &&
          validId(team.id) &&
          !ids.has(team.id) &&
          typeof team.name === 'string' &&
          team.name.trim() &&
          team.name.length <= 40,
      );
      ids.add(team.id);
    }
    for (const round of raw.rounds) {
      verify(
        round && Array.isArray(round.matches) && round.matches.length > 0 && round.matches.length <= 256,
      );
      for (const match of round.matches) {
        if (raw.format === 'ffa') {
          verify(match && validId(match.id) && !matches.has(match.id) && Array.isArray(match.teamIds) && match.teamIds.length >= 2 && match.teamIds.length <= 16 &&
            new Set(match.teamIds).size === match.teamIds.length && match.teamIds.every(id=>ids.has(id)) &&
            (match.places === null || FreeForAll.validPlaces(match.places,match.teamIds.length)));
          matches.add(match.id); continue;
        }
        verify(
          match &&
            validId(match.id) &&
            !matches.has(match.id) &&
            Array.isArray(match.teamIds) &&
            match.teamIds.length === 2,
        );
        const [a, b] = match.teamIds;
        verify(ids.has(a) && a !== b && (b === null || ids.has(b)));
        verify(
          !match.scores ||
            (Array.isArray(match.scores) &&
              match.scores.length === 2 &&
              match.scores.every((n) => n === null || (Number.isSafeInteger(n) && n >= 0))),
        );
        matches.add(match.id);
      }
    }
    const normalized = normalizeTournament(raw);
    verify(normalized.rounds.length === raw.rounds.length);
    return normalized;
  }
  globalThis.TournamentData = { theme, newId, normalizeString, normalizeTournament, pruneBattles, portable };
})();

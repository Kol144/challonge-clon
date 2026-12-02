(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TournamentBracket = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FORMATS = Object.freeze({
    knockout: 'Eliminación directa',
    double: 'Doble eliminación',
    roundrobin: 'Liga · todos contra todos',
    swiss: 'Sistema suizo',
    groups: 'Grupos + playoffs'
  });
  const BEST_OF = Object.freeze([1, 3, 5, 7]);
  const DEFAULT_SCORING = Object.freeze({ win: 3, draw: 1, loss: 0, bronze: false, bestOf: 1 });

  function normalizeFormat(format) {
    return Object.prototype.hasOwnProperty.call(FORMATS, format) ? format : 'knockout';
  }

  function normalizeBestOf(value) {
    const number = Number(value);
    return BEST_OF.includes(number) ? number : DEFAULT_SCORING.bestOf;
  }

  function scoringValue(value, fallback) {
    if (value === null || value === undefined || value === '') return fallback;
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(999, Math.max(0, Math.trunc(number)));
  }

  function normalizeScoring(scoring) {
    return {
      win: scoringValue(scoring?.win, DEFAULT_SCORING.win),
      draw: scoringValue(scoring?.draw, DEFAULT_SCORING.draw),
      loss: scoringValue(scoring?.loss, DEFAULT_SCORING.loss),
      bronze: scoring?.bronze === true,
      bestOf: normalizeBestOf(scoring?.bestOf)
    };
  }

  function seriesTarget(bestOf) {
    return Math.ceil(normalizeBestOf(bestOf) / 2);
  }

  function shuffled(items) {
    const result = items.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
  }

  function nextPowerOfTwo(value) {
    let size = 2;
    while (size < value) size *= 2;
    return size;
  }

  function roundName(teamCount) {
    if (teamCount <= 2) return 'GRAN FINAL';
    if (teamCount <= 4) return 'SEMIFINALES';
    if (teamCount <= 8) return 'CUARTOS DE FINAL';
    if (teamCount <= 16) return 'OCTAVOS DE FINAL';
    if (teamCount <= 32) return 'DIECISEISAVOS DE FINAL';
    return `RONDA DE ${teamCount}`;
  }

  function makeMatch(teamIds, options = {}) {
    const bye = teamIds[1] == null;
    return {
      id: `match-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
      teamIds,
      scores: [null, null],
      winnerId: bye ? teamIds[0] : null,
      draw: false,
      bye,
      isBronze: !!options.isBronze,
      bracket: options.bracket || 'winners',
      phase: options.phase || null
    };
  }

  function pairUp(ids) {
    const entrants = ids.filter(Boolean);
    const matches = [];
    for (let index = 0; index + 1 < entrants.length; index += 2) matches.push(makeMatch([entrants[index], entrants[index + 1]]));
    if (entrants.length % 2) matches.push(makeMatch([entrants[entrants.length - 1], null]));
    return matches;
  }

  function buildBracketRound(teamIds, shouldShuffle = true) {
    const clean = teamIds.filter(Boolean);
    const entrants = shouldShuffle ? shuffled(clean) : clean;
    if (entrants.length < 2) return null;
    const bracketSize = nextPowerOfTwo(entrants.length);
    const byes = bracketSize - entrants.length;
    const matches = entrants.slice(0, byes).map(id => makeMatch([id, null]));
    for (let index = byes; index < entrants.length; index += 2) {
      matches.push(makeMatch([entrants[index], entrants[index + 1]]));
    }
    return { name: roundName(bracketSize), teamCount: bracketSize, matches, seeded: true, isFinal: bracketSize === 2, bracket: 'winners' };
  }

  function createInitialRound(teamIds) {
    return buildBracketRound(teamIds, true);
  }

  function createSeededRound(teamIds) {
    return buildBracketRound(teamIds, false);
  }

  function buildNextBracketRound(winnerIds, shouldShuffle = true) {
    const clean = winnerIds.filter(Boolean);
    const ids = shouldShuffle ? shuffled(clean) : clean;
    return {
      name: roundName(ids.length),
      teamCount: ids.length,
      matches: Array.from({ length: Math.floor(ids.length / 2) }, (_, index) => makeMatch([ids[index * 2], ids[index * 2 + 1]])),
      seeded: true,
      isFinal: ids.length === 2,
      bracket: 'winners'
    };
  }

  function createNextRound(winnerIds) {
    return buildNextBracketRound(winnerIds, true);
  }

  function createSeededNextRound(winnerIds) {
    if (winnerIds.filter(Boolean).length < 2) return null;
    return buildNextBracketRound(winnerIds, false);
  }

  function createBronzeRound(loserIds) {
    const ids = loserIds.filter(Boolean);
    if (ids.length !== 2) return null;
    return { name: 'PARTIDO POR EL BRONCE', teamCount: 2, matches: [makeMatch(ids, { isBronze: true })], seeded: true, isBronze: true };
  }

  // --- Ligas (round robin) ---

  function roundRobinSchedule(teamIds) {
    const ids = shuffled(teamIds.filter(Boolean));
    if (ids.length < 2) return [];
    const entrants = ids.length % 2 ? [...ids, null] : ids.slice();
    const slots = entrants.length;
    const schedule = [];
    for (let roundIndex = 0; roundIndex < slots - 1; roundIndex += 1) {
      const matches = [];
      for (let index = 0; index < slots / 2; index += 1) {
        const home = entrants[index];
        const away = entrants[slots - 1 - index];
        if (home && away) matches.push(makeMatch([home, away]));
      }
      if (matches.length) schedule.push(matches);
      entrants.splice(1, 0, entrants.pop());
    }
    return schedule;
  }

  function createRoundRobinRounds(teamIds) {
    const schedule = roundRobinSchedule(teamIds);
    return schedule.map((matches, index) => ({
      name: `JORNADA ${index + 1}`,
      teamCount: teamIds.length,
      matches,
      seeded: true,
      format: 'roundrobin'
    }));
  }

  // --- Grupos + playoffs ---

  function createGroupRounds(tournament) {
    const ids = shuffled(tournament.teams.map(team => team.id));
    if (ids.length < 4) return createRoundRobinRounds(ids);
    const groups = [[], []];
    ids.forEach((id, index) => groups[index % 2].push(id));
    tournament.groups = groups.map((teamIds, index) => ({ name: `GRUPO ${index === 0 ? 'A' : 'B'}`, teamIds }));
    const schedules = groups.map(teamIds => roundRobinSchedule(teamIds));
    const jornadas = Math.max(...schedules.map(schedule => schedule.length));
    const rounds = [];
    for (let jornada = 0; jornada < jornadas; jornada += 1) {
      schedules.forEach((schedule, groupIndex) => {
        if (!schedule[jornada]) return;
        rounds.push({
          name: `${tournament.groups[groupIndex].name} · JORNADA ${jornada + 1}`,
          teamCount: groups[groupIndex].length,
          matches: schedule[jornada],
          seeded: true,
          phase: 'groups',
          groupIndex
        });
      });
    }
    return rounds;
  }

  function createPlayoffRound(tournament) {
    const groups = tournament.groups || [];
    const qualified = groups.map(group => rankTeamsOf(tournament, group.teamIds).slice(0, 2));
    if (qualified.length < 2 || qualified.some(list => list.length < 2)) return null;
    const qualifiers = [qualified[0][0].id, qualified[1][1].id, qualified[1][0].id, qualified[0][1].id];
    const round = createSeededRound(qualifiers);
    if (!round) return null;
    round.phase = 'playoffs';
    round.isFinal = qualifiers.length <= 2;
    if (round.isFinal) round.name = 'GRAN FINAL';
    return round;
  }

  // --- Suizo ---

  function swissRoundLimit(tournament) {
    const teams = tournament.teams.length;
    const rounds = Math.max(3, Math.ceil(Math.log2(Math.max(2, teams))));
    return Math.min(rounds, Math.max(1, teams - 1));
  }

  function playedPairs(tournament) {
    const pairs = new Set();
    (tournament.rounds || []).forEach(round => (round.matches || []).forEach(match => {
      if (!match.teamIds[1]) return;
      pairs.add([match.teamIds[0], match.teamIds[1]].sort().join('|'));
    }));
    return pairs;
  }

  function createSwissRound(tournament) {
    const ids = rankTeams(tournament).map(team => team.id);
    if (ids.length < 2) return null;
    const pairs = playedPairs(tournament);
    const remaining = ids.slice();
    const matches = [];
    while (remaining.length > 1) {
      const first = remaining.shift();
      let index = remaining.findIndex(id => !pairs.has([first, id].sort().join('|')));
      if (index === -1) index = 0;
      const second = remaining.splice(index, 1)[0];
      matches.push(makeMatch([first, second]));
    }
    if (remaining.length) matches.push(makeMatch([remaining[0], null]));
    return {
      name: `RONDA ${(tournament.rounds?.length || 0) + 1}`,
      teamCount: ids.length,
      matches,
      seeded: true,
      format: 'swiss'
    };
  }

  // --- Puntuación y clasificación ---

  function matchCountsForPoints(tournament, match, scoring) {
    if (!match || match.bye || !match.teamIds[1]) return false;
    if (match.isBronze && !scoring.bronze) return false;
    return true;
  }

  function updateRecords(tournament) {
    const scoring = normalizeScoring(tournament.scoring);
    const teamMap = new Map((tournament.teams || []).map(team => [team.id, team]));
    tournament.teams.forEach(team => { team.wins = 0; team.draws = 0; team.losses = 0; team.points = 0; });
    (tournament.rounds || []).forEach(round => (round.matches || []).forEach(match => {
      if (!matchCountsForPoints(tournament, match, scoring)) return;
      const [firstId, secondId] = match.teamIds;
      const first = teamMap.get(firstId);
      const second = teamMap.get(secondId);
      if (match.draw) {
        if (first) { first.draws += 1; first.points += scoring.draw; }
        if (second) { second.draws += 1; second.points += scoring.draw; }
        return;
      }
      if (!match.winnerId) return;
      const winner = first?.id === match.winnerId ? first : second;
      const loser = first?.id === match.winnerId ? second : first;
      if (winner) { winner.wins += 1; winner.points += scoring.win; }
      if (loser) { loser.losses += 1; loser.points += scoring.loss; }
    }));
  }

  function rankTeamsOf(tournament, teamIds) {
    const allowed = teamIds ? new Set(teamIds) : null;
    return tournament.teams
      .filter(team => !allowed || allowed.has(team.id))
      .slice()
      .sort((one, two) =>
        (two.points || 0) - (one.points || 0) ||
        (two.wins || 0) - (one.wins || 0) ||
        (two.draws || 0) - (one.draws || 0) ||
        (one.losses || 0) - (two.losses || 0) ||
        String(one.name).localeCompare(String(two.name), 'es'));
  }

  function rankTeams(tournament) {
    return rankTeamsOf(tournament, null);
  }

  // --- Resultados ---

  function toScore(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    return Math.max(0, Math.trunc(number));
  }

  function roundLocked(tournament, roundIndex) {
    const format = normalizeFormat(tournament.format);
    const later = (tournament.rounds || []).slice(roundIndex + 1).filter(round => !round.isBronze);
    if (!later.length) return false;
    if (format === 'roundrobin') return false;
    if (format === 'groups') return later.some(round => round.phase === 'playoffs');
    return true;
  }

  function allowsDraw(tournament, round) {
    const format = normalizeFormat(tournament.format);
    if (format === 'roundrobin' || format === 'swiss') return true;
    if (format === 'groups') return round?.phase !== 'playoffs';
    return false;
  }

  function setScore(tournament, roundIndex, matchIndex, first, second) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye || !match.teamIds[1]) return false;
    if (roundLocked(tournament, roundIndex)) return false;
    const target = seriesTarget(tournament.scoring?.bestOf);
    const one = toScore(first);
    const two = toScore(second);
    if (one === null || two === null) return false;
    if (one === two) {
      if (!allowsDraw(tournament, round) || one > target) return false;
    } else if (one > target || two > target) return false;
    match.scores = [one, two];
    if (one === two) {
      match.draw = true;
      match.winnerId = null;
    } else {
      match.draw = false;
      match.winnerId = one > two ? match.teamIds[0] : match.teamIds[1];
    }
    updateRecords(tournament);
    return true;
  }

  function setWinner(tournament, roundIndex, matchIndex, winnerId) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye || !match.teamIds.includes(winnerId)) return false;
    if (roundLocked(tournament, roundIndex)) return false;
    const target = seriesTarget(tournament.scoring?.bestOf);
    match.winnerId = winnerId;
    match.draw = false;
    match.scores = match.teamIds[0] === winnerId ? [target, 0] : [0, target];
    updateRecords(tournament);
    return true;
  }

  function clearWinner(tournament, roundIndex, matchIndex) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye || (!match.winnerId && !match.draw)) return false;
    if (roundLocked(tournament, roundIndex)) return false;
    match.winnerId = null;
    match.draw = false;
    match.scores = [null, null];
    updateRecords(tournament);
    return true;
  }

  function matchDecided(match, allowDraws) {
    if (!match) return false;
    if (match.bye) return true;
    return !!match.winnerId || (allowDraws && match.draw === true);
  }

  function isEliminationRound(tournament, round) {
    const format = normalizeFormat(tournament.format);
    if (round?.isBronze) return true;
    if (format === 'knockout' || format === 'double') return true;
    if (format === 'groups') return round?.phase === 'playoffs';
    return false;
  }

  function roundAllowsDraw(tournament, round) {
    return !isEliminationRound(tournament, round) || (normalizeFormat(tournament.format) === 'groups' && round?.phase === 'groups');
  }

  // --- Avance de rondas ---

  function advanceKnockout(tournament, roundIndex) {
    const rounds = tournament.rounds || [];
    const round = rounds[roundIndex];
    if (!round || round.isBronze || round.isFinal) return null;
    if (rounds.slice(roundIndex + 1).some(item => !item.isBronze)) return null;
    if (!round.matches.length || !round.matches.every(match => match.winnerId)) return null;
    const next = createNextRound(round.matches.map(match => match.winnerId));
    if (!next.matches.length) return null;
    rounds.push(next);
    if (round.name === 'SEMIFINALES' && round.matches.length === 2 && round.matches.every(match => match.teamIds[1])) {
      const losers = round.matches.map(match => match.teamIds.find(id => id !== match.winnerId));
      const bronze = createBronzeRound(losers);
      if (bronze) rounds.push(bronze);
    }
    updateRecords(tournament);
    return next;
  }

  function advanceSwiss(tournament) {
    const rounds = tournament.rounds || [];
    const round = rounds[rounds.length - 1];
    if (!round || !round.matches.every(match => matchDecided(match, true))) return null;
    if (rounds.length >= swissRoundLimit(tournament)) return null;
    const next = createSwissRound(tournament);
    if (!next || !next.matches.length) return null;
    rounds.push(next);
    updateRecords(tournament);
    return next;
  }

  function advanceGroups(tournament, roundIndex) {
    const rounds = tournament.rounds || [];
    const hasPlayoffs = rounds.some(round => round.phase === 'playoffs');
    if (hasPlayoffs) return advanceKnockout(tournament, roundIndex);
    const groupRounds = rounds.filter(round => round.phase === 'groups');
    if (!groupRounds.length) return null;
    if (!groupRounds.every(round => round.matches.every(match => matchDecided(match, true)))) return null;
    const playoffs = createPlayoffRound(tournament);
    if (!playoffs) return null;
    rounds.push(playoffs);
    updateRecords(tournament);
    return playoffs;
  }

  function advanceDouble(tournament) {
    const rounds = tournament.rounds || [];
    const winnersRounds = rounds.filter(round => round.bracket === 'winners');
    const losersRounds = rounds.filter(round => round.bracket === 'losers');
    const lastWinners = winnersRounds[winnersRounds.length - 1];
    if (!lastWinners || !lastWinners.matches.length) return null;
    if (!lastWinners.matches.every(match => match.winnerId)) return null;
    const lastLosers = losersRounds[losersRounds.length - 1];
    if (lastLosers && !lastLosers.matches.every(match => match.winnerId)) return null;

    const winnersAlive = lastWinners.matches.map(match => match.winnerId).filter(Boolean);
    const losersAlive = lastLosers ? lastLosers.matches.map(match => match.winnerId).filter(Boolean) : [];
    const pendingLosers = lastWinners.losersHandled
      ? []
      : lastWinners.matches.map(match => match.teamIds.find(id => id !== match.winnerId)).filter(Boolean);

    if (pendingLosers.length) {
      const entrants = [...losersAlive, ...pendingLosers];
      if (entrants.length > 1) {
        const round = { name: `REPESCA ${losersRounds.length + 1}`, bracket: 'losers', teamCount: entrants.length, matches: pairUp(entrants), seeded: true };
        lastWinners.losersHandled = true;
        rounds.push(round);
        updateRecords(tournament);
        return round;
      }
    }

    if (lastWinners.matches.length > 1) {
      const next = createSeededNextRound(winnersAlive);
      if (next) {
        if (next.matches.length === 1) { next.name = 'FINAL DE GANADORES'; next.isFinal = false; }
        rounds.push(next);
        updateRecords(tournament);
        return next;
      }
    }

    if (losersAlive.length > 1) {
      const round = { name: `REPESCA ${losersRounds.length + 1}`, bracket: 'losers', teamCount: losersAlive.length, matches: pairUp(losersAlive), seeded: true };
      rounds.push(round);
      updateRecords(tournament);
      return round;
    }

    if (winnersAlive.length && losersAlive.length && !rounds.some(round => round.bracket === 'final')) {
      const final = { name: 'GRAN FINAL', bracket: 'final', teamCount: 2, matches: [makeMatch([winnersAlive[0], losersAlive[0]], { bracket: 'final' })], seeded: true, isFinal: true };
      rounds.push(final);
      updateRecords(tournament);
      return final;
    }
    return null;
  }

  function advanceRound(tournament, roundIndex) {
    const format = normalizeFormat(tournament.format);
    if (format === 'roundrobin') return null;
    if (format === 'swiss') return advanceSwiss(tournament);
    if (format === 'double') return advanceDouble(tournament);
    if (format === 'groups') return advanceGroups(tournament, roundIndex);
    return advanceKnockout(tournament, roundIndex);
  }

  function nextRoundLabel(tournament, round) {
    const format = normalizeFormat(tournament.format);
    const rounds = tournament.rounds || [];
    const last = rounds[rounds.length - 1];
    if (!last || last !== round) return null;
    const allowDraws = roundAllowsDraw(tournament, round);
    if (!round.matches.length || !round.matches.every(match => matchDecided(match, allowDraws))) return null;
    if (format === 'roundrobin') return null;
    if (format === 'double') {
      if (round.bracket === 'final') return null;
      return 'SIGUIENTE RONDA';
    }
    if (format === 'swiss') {
      if (rounds.length >= swissRoundLimit(tournament)) return null;
      return `RONDA ${rounds.length + 1}`;
    }
    if (format === 'groups' && !rounds.some(item => item.phase === 'playoffs')) return 'PLAYOFFS';
    if (round.isFinal) return null;
    if (round.matches.length <= 1) return null;
    return roundName(round.matches.length);
  }

  function championOf(tournament) {
    const rounds = tournament.rounds || [];
    const final = rounds.find(round => round.isFinal && round.matches[0]?.winnerId && !round.isBronze);
    if (final) return tournament.teams.find(team => team.id === final.matches[0].winnerId) || null;
    const format = normalizeFormat(tournament.format);
    if (format !== 'roundrobin' && format !== 'swiss') return null;
    const decided = rounds.length > 0 && rounds.every(round => round.matches.every(match => matchDecided(match, true)));
    if (!decided) return null;
    const played = rounds.some(round => round.matches.some(match => match.winnerId || match.draw));
    if (!played) return null;
    const [top] = rankTeams(tournament);
    return top || null;
  }

  function hasPlayedMatches(tournament) {
    if (!tournament) return false;
    if (tournament.startedAt) return true;
    return (tournament.rounds || []).some(round => (round.matches || []).some(match => {
      if (!match || match.bye || !match.teamIds?.[1]) return false;
      if (match.winnerId || match.draw) return true;
      if (Array.isArray(match.scores) && match.scores.some(score => score !== null && score !== undefined)) return true;
      if (Array.isArray(match.apiGames) && match.apiGames.length > 0) return true;
      return Boolean(match.apiStartedAt);
    }));
  }

  function prepareRounds(tournament) {
    const format = normalizeFormat(tournament.format);
    const ids = (tournament.teams || []).map(team => team.id);
    if (format !== 'groups') tournament.groups = undefined;
    if (ids.length < 2) {
      tournament.rounds = [];
      tournament.groups = undefined;
      return tournament.rounds;
    }
    if (format === 'roundrobin') tournament.rounds = createRoundRobinRounds(ids);
    else if (format === 'groups') tournament.rounds = createGroupRounds(tournament);
    else if (format === 'swiss') {
      tournament.rounds = [];
      const first = createSwissRound(tournament);
      tournament.rounds = first ? [first] : [];
    } else tournament.rounds = [createInitialRound(ids)].filter(Boolean);
    updateRecords(tournament);
    return tournament.rounds;
  }

  function removeTeam(tournament, teamId) {
    if (!tournament || !teamId || hasPlayedMatches(tournament)) return false;
    const before = (tournament.teams || []).length;
    tournament.teams = (tournament.teams || []).filter(team => team.id !== teamId);
    if (tournament.teams.length === before) return false;
    prepareRounds(tournament);
    return true;
  }

  function resetBracket(tournament) {
    if (!tournament || hasPlayedMatches(tournament)) return false;
    tournament.groups = undefined;
    prepareRounds(tournament);
    return true;
  }

  // --- Datos de la API ---

  function battleCandidates(tournament, match, api) {
    const start = Math.max(api.battleTime(tournament.startedAt), api.battleTime(match.apiStartedAt));
    if (!Number.isFinite(start)) return [];
    const rosters = match.apiRosters || match.teamIds.map(id => api.roster(
      (tournament.teams.find(team => team.id === id)?.playerTags || []).map(tag => ({ tag }))
    ));
    if (rosters.some(roster => !roster) || rosters[0] === rosters[1]) return [];
    const recorded = new Set((tournament.rounds || []).flatMap(round =>
      round.matches.flatMap(item => (item.apiGames || []).map(game => game.key))
    ));
    const comparable = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const candidates = [];
    for (const battle of tournament.apiBattles || []) {
      const key = api.battleKey(battle);
      if (!key || recorded.has(key) || api.battleTime(battle.battleTime) < start || battle.teams.length !== 2) continue;
      if (battle.type && !['friendly', 'friendlybattle'].includes(comparable(battle.type))) continue;
      if (match.apiMap && comparable(match.apiMap) !== comparable(battle.map)) continue;
      if (match.apiMode && comparable(match.apiMode) !== comparable(battle.mode)) continue;
      const groups = battle.teams.map(team => api.roster(team));
      if (!rosters.every(roster => groups.includes(roster))) continue;
      const winners = new Set();
      for (const report of api.battleReports(battle)) {
        let tag;
        try { tag = api.cleanTag(report.tag); } catch { continue; }
        const side = rosters.findIndex(roster => roster.split(',').includes(tag));
        if (side >= 0 && report.result === 'victory') winners.add(match.teamIds[side]);
        if (side >= 0 && report.result === 'defeat') winners.add(match.teamIds[1 - side]);
        if (side >= 0 && report.result === 'draw') winners.add(null);
      }
      candidates.push({ key, battle, winnerId: winners.size === 1 ? [...winners][0] : null, known: winners.size === 1 });
    }
    return candidates.sort((a, b) => api.battleTime(b.battle.battleTime) - api.battleTime(a.battle.battleTime));
  }

  function recordApiBattle(tournament, roundIndex, matchIndex, key, api) {
    const match = tournament.rounds?.[roundIndex]?.matches?.[matchIndex];
    if (!match || match.bye || roundLocked(tournament, roundIndex) || match.winnerId || match.draw) return false;
    const candidate = battleCandidates(tournament, match, api).find(item => item.key === key);
    if (!candidate?.known || !candidate.battle.type) return false;
    match.apiGames ||= [];
    if (match.apiGames.length >= 30) return false;
    match.apiGames.push({
      key, winnerId: candidate.winnerId, battleTime: candidate.battle.battleTime,
      mode: candidate.battle.mode, map: candidate.battle.map
    });
    return true;
  }

  function displayMode(mode) {
    const names = {
      gemGrab: 'Atrapagemas', brawlBall: 'Balón Brawl', heist: 'Atraco', bounty: 'Caza',
      knockout: 'Noqueo', hotZone: 'Zona restringida', soloShowdown: 'Supervivencia',
      duoShowdown: 'Supervivencia dúo', duels: 'Duelos', wipeout: 'Eliminación',
      basketBrawl: 'Basket Brawl', volleyBrawl: 'Volley Brawl', payload: 'Carga',
      paintBrawl: 'Paint Brawl', holdTheTrophy: 'A por el trofeo', ranked: 'Clasificatoria'
    };
    if (!mode) return 'Sin datos';
    return withoutAccents(names[mode] || mode.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, character => character.toUpperCase()));
  }

  function withoutAccents(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function renderMatchDetails(tournament, roundIndex, matchIndex, options) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye) return;
    const root = options.root;
    const escape = options.escapeHtml;
    const teamById = id => tournament.teams.find(team => team.id === id);
    const one = teamById(match.teamIds[0]);
    const two = teamById(match.teamIds[1]);
    const api = options.api;
    const candidates = api ? battleCandidates(tournament, match, api) : [];
    const battle = candidates[0]?.battle;
    const reviewLocked = roundLocked(tournament, roundIndex) || match.winnerId || match.draw;
    const games = match.apiGames || [];
    const tally = match.teamIds.map(id => games.filter(game => game.winnerId === id).length);
    const review = !tournament.startedAt || reviewLocked ? '' : !match.apiStartedAt
      ? '<section class="winner-choice"><label>Modo oficial (opcional) <input data-api-mode placeholder="brawlBall" maxlength="40"></label> <label>Mapa (opcional) <input data-api-map maxlength="60"></label> <button type="button" class="winner-choice-reset" data-start-api-match>EMPEZAR SEGUIMIENTO DEL CRUCE</button></section>'
      : '<section class="winner-choice"><div class="winner-choice-heading">PARTIDAS PENDIENTES DE REVISIÓN</div>' +
        (candidates.length ? candidates.slice(0, 10).map(item =>
          '<p>' + escape(api.formatBattleTime(item.battle.battleTime)) + ' · ' + escape(item.battle.map || 'Mapa sin datos') +
          ' · ' + escape(item.known ? (item.winnerId ? teamById(item.winnerId).name : 'Empate') : 'Resultado sin confirmar') +
          (item.known && item.battle.type ? ' <button type="button" class="winner-choice-reset" data-confirm-api-game="' + escape(item.key) + '">CONTABILIZAR PARTIDA</button>' : '') + '</p>'
        ).join('') : '<p>Esperando una partida amistosa con las dos alineaciones completas.</p>') + '</section>';
    const confirmed = games.length ? '<p class="match-api-source">Partidas confirmadas · ' +
      escape(one.name) + ' ' + tally[0] + ' – ' + tally[1] + ' ' + escape(two.name) +
      (games.some(game => !game.winnerId) ? ' · Empates: ' + games.filter(game => !game.winnerId).length : '') +
      ' · Guarda el marcador de la serie en el formulario de arriba.</p>' : '';
    const fallbackGroup = team => (team.players || []).map((name, index) => ({
      name,
      tag: team.playerTags?.[index] || null,
      brawler: null,
      isStarPlayer: false
    }));
    const groups = battle?.teams?.length >= 2 ? battle.teams.slice(0, 2) : [fallbackGroup(one), fallbackGroup(two)];
    const hasTeamPlayer = (group, team) => group.some(player => (team.playerTags || []).some(tag => {
      try { return options.cleanTag(tag) === options.cleanTag(player.tag); } catch { return false; }
    }));
    if (battle?.teams?.length >= 2 && hasTeamPlayer(groups[0], two) && hasTeamPlayer(groups[1], one)) groups.reverse();
    const groupNames = [one.name, two.name];
    const configured = !!options.apiConfigured;
    const emptyTitle = options.trackingError ? 'No se pudo consultar la API' : configured ? 'Esperando datos de la API' : 'API sin conectar';
    const emptyMessage = options.trackingError || (configured
      ? 'No se ha encontrado en el historial una batalla entre estos dos equipos. Los datos aparecerán cuando la partida esté registrada en Brawl Stars.'
      : 'Conecta la API desde el menú Brawl Stars API para vincular las selecciones del historial a este enfrentamiento.');
    const meta = battle
      ? '<div class="match-api-meta"><span><small>MODO</small><strong>' + escape(displayMode(battle.mode)) + '</strong></span><span><small>MAPA</small><strong>' + escape(battle.map || 'Sin datos') + '</strong></span><span><small>HISTORIAL</small><strong>' + escape(api.formatBattleTime(battle.battleTime)) + '</strong></span></div>'
      : '<div class="match-api-empty"><strong>' + escape(emptyTitle) + '</strong><p>' + escape(emptyMessage) + '</p></div>';
    const players = groups.map((group, groupIndex) => '<section class="match-player-team"><h3>' + escape(groupNames[groupIndex] || (groupIndex === 0 ? one.name : two.name)) + '</h3>' +
      (group.length ? group.map(player => '<div class="match-player"><span>' + escape(withoutAccents(player.name || 'Jugador')) + (player.isStarPlayer ? '<b class="star-player-badge" title="Jugador estrella">★ ESTELAR</b>' : '') + '</span><small>' + escape(player.tag || '') + '</small><strong>' + escape(withoutAccents(player.brawler || 'Brawler sin datos')) + '</strong></div>').join('') : '<p class="match-no-players">Sin jugadores registrados en la API.</p>') + '</section>').join('');
    const locked = roundLocked(tournament, roundIndex);
    const scoring = normalizeScoring(tournament.scoring);
    const target = seriesTarget(scoring.bestOf);
    const winnerChoice = '<section class="winner-choice"><div class="winner-choice-heading">ELIGE AL GANADOR · RESULTADO PROVISIONAL</div><div class="winner-choice-buttons">' +
      [one, two].map(team => '<button type="button" class="winner-choice-button' + (match.winnerId === team.id ? ' selected' : '') + '" data-winner-id="' + escape(team.id) + '" ' + (locked ? 'disabled' : '') + '>' + escape(team.name) + (match.winnerId === team.id ? ' ✓' : '') + '</button>').join('') +
      '</div><button type="button" class="winner-choice-reset" data-clear-winner ' + (!match.winnerId && !match.draw || locked ? 'disabled' : '') + '>TODAVÍA POR DECIDIR</button>' + (locked ? '<small>El ganador quedó fijado al pasar de ronda.</small>' : '') + '</section>';
    const drawHint = roundAllowsDraw(tournament, round)
      ? 'Marca el mismo marcador en los dos lados para declarar empate.'
      : 'En esta ronda hace falta un ganador: el empate no está permitido.';
    const scoreEditor = '<section class="winner-choice match-score-editor"><div class="winner-choice-heading">MARCADOR · MEJOR DE ' + scoring.bestOf + '</div>' +
      '<div class="match-score-inputs"><label><span>' + escape(one.name) + '</span><input type="number" min="0" max="' + target + '" step="1" inputmode="numeric" value="' + (match.scores?.[0] ?? '') + '" data-score-index="0" ' + (locked ? 'disabled' : '') + '></label>' +
      '<b aria-hidden="true">–</b>' +
      '<label><span>' + escape(two.name) + '</span><input type="number" min="0" max="' + target + '" step="1" inputmode="numeric" value="' + (match.scores?.[1] ?? '') + '" data-score-index="1" ' + (locked ? 'disabled' : '') + '></label></div>' +
      '<button type="button" class="winner-choice-reset" data-save-score ' + (locked ? 'disabled' : '') + '>GUARDAR MARCADOR</button>' +
      '<small>' + escape(drawHint) + ' Gana quien llegue a ' + target + '.</small></section>';
    root.innerHTML = '<div class="match-detail-versus"><span>' + escape(one.name) + '</span><b>VS</b><span>' + escape(two.name) + '</span></div>' + winnerChoice + scoreEditor + review + confirmed + meta +
      '<div class="match-api-source">' + (battle ? 'Posible partida del cruce · pendiente de revisión' : 'Selecciones y jugador estrella pendientes de los datos de la partida') + '</div>' +
      '<div class="match-player-grid">' + players + '</div>';
    root.querySelector('[data-start-api-match]')?.addEventListener('click', () =>
      options.onApiStart?.(root.querySelector('[data-api-mode]').value, root.querySelector('[data-api-map]').value));
    root.querySelectorAll('[data-confirm-api-game]').forEach(button => {
      button.onclick = () => options.onApiConfirm?.(button.dataset.confirmApiGame);
    });
    root.querySelectorAll('[data-winner-id]:not([disabled])').forEach(button => {
      button.onclick = () => options.onWinnerSelected?.(button.dataset.winnerId);
    });
    root.querySelector('[data-clear-winner]:not([disabled])')?.addEventListener('click', () => options.onWinnerCleared?.());
    root.querySelector('[data-save-score]:not([disabled])')?.addEventListener('click', () => {
      const inputs = root.querySelectorAll('[data-score-index]');
      options.onScoreSaved?.(inputs[0]?.value, inputs[1]?.value);
    });
  }

  function drawBracketConnectors(area) {
    const grids = area.querySelectorAll('.bracket-grid[data-connectors="true"]');
    grids.forEach(grid => {
      const svg = grid.querySelector('.bracket-connectors');
      if (!svg) return;
      const roundEls = [...grid.querySelectorAll(':scope > .round')];
      if (roundEls.length < 2) { svg.innerHTML = ''; return; }
      const gridRect = grid.getBoundingClientRect();
      const width = Math.max(grid.scrollWidth, Math.ceil(gridRect.width));
      const height = Math.max(grid.scrollHeight, Math.ceil(gridRect.height));
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      const paths = [];
      for (let r = 0; r < roundEls.length - 1; r += 1) {
        const currentCards = [...roundEls[r].querySelectorAll('.match[data-match-teams]')];
        const nextCards = [...roundEls[r + 1].querySelectorAll('.match[data-match-teams]')];
        if (!currentCards.length || !nextCards.length) continue;
        currentCards.forEach(card => {
          const winnerId = card.dataset.winnerId || '';
          const teams = card.dataset.matchTeams ? card.dataset.matchTeams.split(',') : [];
          let target = null;
          if (winnerId) {
            target = nextCards.find(next => (next.dataset.matchTeams || '').split(',').includes(winnerId));
          } else {
            target = nextCards.find(next => {
              const nextTeams = (next.dataset.matchTeams || '').split(',');
              return teams.some(id => id && nextTeams.includes(id));
            });
          }
          if (!target) return;
          const fromRect = card.getBoundingClientRect();
          const toRect = target.getBoundingClientRect();
          const x1 = Math.round(fromRect.right - gridRect.left);
          const y1 = Math.round(fromRect.top + fromRect.height / 2 - gridRect.top);
          const x2 = Math.round(toRect.left - gridRect.left);
          const y2 = Math.round(toRect.top + toRect.height / 2 - gridRect.top);
          if (x2 <= x1) return;
          const midX = Math.round(x1 + (x2 - x1) / 2);
          const cls = winnerId ? 'connector-path connector-decided' : 'connector-path';
          paths.push(`<path class="${cls}" d="M ${x1} ${y1} H ${midX} V ${y2} H ${x2}" />`);
        });
      }
      svg.innerHTML = paths.join('');
    });
  }

  let activeResizeCleanup = null;

  function render(tournament, area, options) {
    const escape = options.escapeHtml;
    const format = normalizeFormat(tournament.format);
    if (activeResizeCleanup) { activeResizeCleanup(); activeResizeCleanup = null; }
    if (!tournament.teams.length) {
      area.innerHTML = '<div class="empty-state"><strong>Tu bracket empieza con los equipos</strong>Añade participantes desde el menú Equipos.</div>';
      return;
    }
    if (!(tournament.rounds || []).length) {
      prepareRounds(tournament);
      if ((tournament.rounds || []).length) options.save();
    }
    const rounds = tournament.rounds || [];
    if (!rounds.length) {
      area.innerHTML = '<div class="empty-state"><strong>Hace falta al menos 2 equipos</strong>Añade otro equipo para sortear el bracket.</div>';
      return;
    }
    rounds.forEach((round, index) => {
      round.teamCount = round.teamCount || Math.max(2, round.matches.length * 2);
      round.isBronze = round.isBronze || round.name === 'PARTIDO POR EL BRONCE';
      const elimination = isEliminationRound(tournament, round);
      if (elimination && !round.isFinal) {
        if (format === 'double') {
          round.isFinal = round.bracket === 'final' || round.name === 'GRAN FINAL';
        } else {
          round.isFinal = round.name === 'GRAN FINAL' || round.bracket === 'final' || (index === rounds.length - 1 && round.matches.length === 1 && !round.isBronze && round.teamCount <= 2);
        }
      }
      round.matches.forEach(match => {
        match.scores = Array.isArray(match.scores) ? match.scores : [null, null];
        match.bye = match.bye || match.teamIds[1] == null;
        if (match.bye && !match.winnerId) match.winnerId = match.teamIds[0];
      });
    });
    const teamMap = new Map(tournament.teams.map(team => [team.id, team]));
    const teamById = id => teamMap.get(id);
    const champion = championOf(tournament);
    const scoring = normalizeScoring(tournament.scoring);

    const renderRoundColumn = (round, roundIndex) => {
      const cards = round.matches.map((match, matchIndex) => {
        const one = teamById(match.teamIds[0]);
        const two = teamById(match.teamIds[1]);
        const label = match.isBronze ? 'PARTIDO POR EL BRONCE' : round.name;
        const title = one && two ? one.name + ' vs ' + two.name : (one?.name || 'Partido');
        const loserId = match.winnerId && two ? match.teamIds.find(id => id !== match.winnerId) : null;
        const cardClass = 'match' + (round.isFinal ? ' final-card' : '') + (match.isBronze ? ' bronze-card' : '') + (!two ? ' bye-match' : '') + (match.draw ? ' draw-match' : '') + (match.winnerId && two ? ' decided-match' : '');
        const hasScores = two && Array.isArray(match.scores) && match.scores.some(score => score !== null && score !== undefined);
        const teamRow = (team, slotIndex) => {
          const isWinner = match.winnerId === team?.id;
          const crown = isWinner ? '<img class="winner-crown" src="./assets/corona-estelar.png" alt="" aria-hidden="true">' : '';
          const scoreVal = hasScores ? (match.scores[slotIndex] ?? '–') : null;
          const scoreBadge = scoreVal !== null ? '<span class="team-score' + (isWinner ? ' is-winner' : '') + '">' + escape(scoreVal) + '</span>' : '';
          return '<div class="team-row' + (isWinner ? ' winner' : '') + (loserId === team?.id ? ' eliminated' : '') + '"><span class="team-name">' + (team ? escape(team.name) : 'Por decidir') + crown + '</span>' + scoreBadge + (isWinner ? '<small class="winner-label">GANADOR</small>' : '') + '</div>';
        };
        const hint = two
          ? (match.draw ? 'EMPATE' : (hasScores ? 'BO' + scoring.bestOf + ' · Marcador ' + match.scores.map(score => score ?? '–').join(' – ') : (match.winnerId ? 'BO' + scoring.bestOf + ' · Ganador confirmado' : 'Pulsa para decidir')))
          : '';
        const matchTeamsAttr = ' data-match-teams="' + escape(match.teamIds.filter(Boolean).join(',')) + '" data-winner-id="' + escape(match.winnerId || '') + '"';
        return '<article class="' + cardClass + '"' + matchTeamsAttr + ' ' + (two ? 'role="button" tabindex="0" data-round-index="' + roundIndex + '" data-match-index="' + matchIndex + '" aria-label="Ver detalles: ' + escape(title) + '"' : 'aria-disabled="true"') + '>' +
          '<div class="match-kicker">' + escape(label) + '</div>' + teamRow(one, 0) + (two ? teamRow(two, 1) : '<div class="team-row bye-label">PASA DIRECTAMENTE</div>') +
          (two ? '<div class="match-hint">' + escape(hint) + '</div>' : '') + '</article>';
      }).join('');
      const label = nextRoundLabel(tournament, round);
      const advanceText = label
        ? (format === 'swiss' ? 'GENERAR ' + label : format === 'double' ? 'GENERAR SIGUIENTE RONDA' : format === 'groups' && label === 'PLAYOFFS' ? 'CERRAR GRUPOS Y GENERAR PLAYOFFS' : 'MEZCLAR EQUIPOS Y PASAR A ' + label)
        : null;
      const advanceButton = advanceText ? '<button type="button" class="advance-round" data-advance-round="' + roundIndex + '">' + escape(advanceText) + '</button>' : '';
      return '<section class="round"><h3>' + escape(round.name) + '</h3>' + cards + advanceButton + '</section>';
    };

    const renderGrid = (entries, useConnectors, sectionTitle) => {
      if (!entries.length) return '';
      const cols = entries.map(entry => renderRoundColumn(entry.round, entry.roundIndex)).join('');
      const svg = useConnectors && entries.length > 1 ? '<svg class="bracket-connectors" aria-hidden="true"></svg>' : '';
      const grid = '<div class="bracket-grid" data-connectors="' + (useConnectors ? 'true' : 'false') + '" style="grid-template-columns:repeat(' + entries.length + ',minmax(250px,1fr))">' + svg + cols + '</div>';
      return sectionTitle ? '<section class="bracket-section"><div class="bracket-section-title">' + escape(sectionTitle) + '</div>' + grid + '</section>' : grid;
    };

    const indexed = rounds.map((round, roundIndex) => ({ round, roundIndex }));
    let contentHtml = '';
    if (format === 'double') {
      const winners = indexed.filter(item => !item.round.isFinal && item.round.bracket !== 'losers' && item.round.bracket !== 'final');
      const losers = indexed.filter(item => item.round.bracket === 'losers');
      const finals = indexed.filter(item => item.round.bracket === 'final' || item.round.isFinal);
      contentHtml = '<div class="bracket-sections">' +
        renderGrid(winners, true, 'CUADRO DE GANADORES') +
        renderGrid(losers, true, 'REPESCA · LOSERS') +
        renderGrid(finals, false, 'GRAN FINAL') +
        '</div>';
    } else if (format === 'groups') {
      const groupEntries = indexed.filter(item => item.round.phase !== 'playoffs' && !item.round.isBronze);
      const playoffEntries = indexed.filter(item => item.round.phase === 'playoffs' || item.round.isBronze);
      contentHtml = '<div class="bracket-sections">' +
        renderGrid(groupEntries, false, 'FASE DE GRUPOS') +
        renderGrid(playoffEntries, true, 'PLAYOFFS') +
        '</div>';
    } else {
      const treeConnectors = format === 'knockout';
      contentHtml = renderGrid(indexed, treeConnectors, '');
    }

    area.innerHTML = contentHtml +
      (champion ? '<div class="champion"><span class="eyebrow">CAMPEÓN</span><strong>' + escape(champion.name) + '</strong></div>' : '');

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => drawBracketConnectors(area));
    } else {
      drawBracketConnectors(area);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const onResize = () => drawBracketConnectors(area);
      window.addEventListener('resize', onResize);
      activeResizeCleanup = () => window.removeEventListener('resize', onResize);
    }

    area.onclick = event => {
      const advanceButton = event.target.closest('[data-advance-round]');
      if (advanceButton) {
        const next = advanceRound(tournament, Number(advanceButton.dataset.advanceRound));
        if (!next) return;
        options.save();
        options.toast('Comienza ' + next.name.toLowerCase());
        options.onUpdate();
        return;
      }
      if (event.target.closest('.score')) return;
      const card = event.target.closest('[data-round-index]');
      if (card) options.openMatch(Number(card.dataset.roundIndex), Number(card.dataset.matchIndex));
    };
    area.onkeydown = event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('.score')) return;
      const card = event.target.closest('[data-round-index]');
      if (!card) return;
      event.preventDefault();
      options.openMatch(Number(card.dataset.roundIndex), Number(card.dataset.matchIndex));
    };
  }

  return {
    shuffled, nextPowerOfTwo, roundName, createInitialRound, createNextRound, createSeededRound, createBronzeRound,
    createRoundRobinRounds, createGroupRounds, createPlayoffRound, createSwissRound, swissRoundLimit,
    setWinner, clearWinner, setScore, advanceRound, updateRecords, normalizeScoring, normalizeFormat, normalizeBestOf,
    seriesTarget, rankTeams, rankTeamsOf, championOf, prepareRounds, matchDecided,
    hasPlayedMatches, removeTeam, resetBracket,
    roundLocked, battleCandidates, recordApiBattle,
    FORMATS, BEST_OF, DEFAULT_SCORING, render, renderMatchDetails
  };
});

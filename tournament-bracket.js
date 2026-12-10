(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TournamentBracket = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ffa = typeof module === 'object' ? require('./free-for-all') : globalThis.FreeForAll;
  const rulesEngine = typeof module === 'object' ? require('./competition-rules') : globalThis.CompetitionRules;
  const FORMATS = Object.freeze({
    knockout: 'Eliminación directa',
    double: 'Doble eliminación',
    roundrobin: 'Liga · todos contra todos',
    swiss: 'Sistema suizo',
    groups: 'Grupos + playoffs', ffa: 'Free For All'
  });
  const PAIRING_MODES = Object.freeze({ random: 'Al azar', points: 'Por puntos de la clasificación' });
  const BEST_OF = Object.freeze([1, 3, 5, 7]);
  const DEFAULT_SCORING = Object.freeze({ win: 3, draw: 1, loss: 0, bronze: false, bestOf: 1 });

  function normalizeFormat(format) {
    return Object.prototype.hasOwnProperty.call(FORMATS, format) ? format : 'knockout';
  }

  function normalizePairing(value, format) {
    if (value === 'random' || value === 'points') return value;
    return format === 'swiss' ? 'points' : 'random';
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
    const bye = options.bye === true && teamIds[1] == null;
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
    if (entrants.length % 2) matches.push(makeMatch([entrants[entrants.length - 1], null], { bye: true }));
    return matches;
  }

  function buildBracketRound(teamIds, shouldShuffle = true) {
    const clean = teamIds.filter(Boolean);
    const entrants = shouldShuffle ? shuffled(clean) : clean;
    if (entrants.length < 2) return null;
    const bracketSize = nextPowerOfTwo(entrants.length);
    const byes = bracketSize - entrants.length;
    const matches = entrants.slice(0, byes).map(id => makeMatch([id, null], { bye: true }));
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
    const requested = rulesEngine.rules(tournament.rules).groupCount;
    const count = [8,4,2].find(n => n <= requested && n * 2 <= ids.length);
    const groups = Array.from({ length: count }, () => []);
    ids.forEach((id, index) => groups[index % count].push(id));
    tournament.groups = groups.map((teamIds, index) => ({ name: `GRUPO ${String.fromCharCode(65 + index)}`, teamIds }));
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
    const count = rulesEngine.rules(tournament.rules).qualifiers;
    const qualified = groups.map(group => rankTeamsOf(tournament, group.teamIds).slice(0, count));
    if (qualified.length < 2 || qualified.some(list => list.length < count)) return null;
    const qualifiers = [];
    for (let i=0; i<qualified.length; i+=2) {
      qualifiers.push(qualified[i][0].id, qualified[i+1][count-1].id);
      if (count === 2) qualifiers.push(qualified[i+1][0].id, qualified[i][1].id);
    }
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
      pairs.add(JSON.stringify([...match.teamIds].sort()));
    }));
    return pairs;
  }

  function createSwissRound(tournament) {
    const ids = orderForPairing(tournament, tournament.teams.map(team => team.id));
    if (ids.length < 2) return null;
    const pairs = playedPairs(tournament);
    const remaining = ids.slice();
    let bye;
    if (remaining.length % 2) {
      const byes = new Map();
      for (const round of tournament.rounds || []) for (const match of round.matches) if (match.bye) {
        const id = match.teamIds[0]; byes.set(id,(byes.get(id) || 0) + 1);
      }
      const minimum = Math.min(...ids.map(id => byes.get(id) || 0));
      bye = remaining.splice(remaining.findLastIndex(id => (byes.get(id) || 0) === minimum),1)[0];
    }
    const matches = [];
    let repeated = false;
    while (remaining.length > 1) {
      const first = remaining.shift();
      let index = remaining.findIndex(id => !pairs.has(JSON.stringify([first,id].sort())));
      if (index === -1) {
        const second = remaining[0];
        const available = (a,b) => !pairs.has(JSON.stringify([a,b].sort()));
        const swap = matches.find(match => available(first,match.teamIds[0]) && available(second,match.teamIds[1]));
        if (swap) {
          const [a,b] = swap.teamIds;
          swap.teamIds = [first,a]; matches.push(makeMatch([second,b])); remaining.shift(); continue;
        }
        repeated = true; index = 0;
      }
      const second = remaining.splice(index, 1)[0];
      matches.push(makeMatch([first, second]));
    }
    if (bye) matches.push(makeMatch([bye, null], { bye: true }));
    return {
      name: `RONDA ${(tournament.rounds?.length || 0) + 1}`,
      teamCount: ids.length,
      matches,
      seeded: true,
      format: 'swiss', pairingNote: repeated ? 'Se repite un cruce al agotar las alternativas de intercambio.' : undefined
    };
  }

  // --- Puntuación y clasificación ---

  function matchCountsForPoints(tournament, match, scoring) {
    if (!match || match.bye || !match.teamIds[1]) return false;
    if (match.isBronze && !scoring.bronze) return false;
    return true;
  }

  function updateRecords(tournament) {
    if (tournament.format === 'ffa') return ffa.records(tournament);
    const scoring = normalizeScoring(tournament.scoring);
    const teamMap = new Map(tournament.teams.map(team => [team.id, team]));
    tournament.teams.forEach(team => { team.wins = 0; team.draws = 0; team.losses = 0; team.points = 0; });
    (tournament.rounds || []).forEach(round => (round.matches || []).forEach(match => {
      if (!matchCountsForPoints(tournament, match, scoring) || !matchDecided(match, allowsDraw(tournament, round))) return;
      const [firstId, secondId] = match.teamIds;
      const first = teamMap.get(firstId);
      const second = teamMap.get(secondId);
      if (!first || !second) return;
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

  function rankingComparator(tournament) {
    const keys = rulesEngine.rules(tournament.rules).tie;
    if (!keys.length) return compareRecords;
    const records = rulesEngine.analyze(tournament, match => matchDecided(match,true));
    return (one,two) => {
      const a = records.get(one.id), b = records.get(two.id);
      if (!a || !b) return 0;
      for (const key of ['points',...keys]) if (a[key] !== b[key]) return b[key]-a[key];
      return 0;
    };
  }

  function rankTeamsOf(tournament, teamIds) {
    const allowed = teamIds ? new Set(teamIds) : null;
    return tournament.teams.filter(team => !allowed || allowed.has(team.id)).sort(rankingComparator(tournament));
  }

  function compareRecords(one, two) {
    return (two.points || 0) - (one.points || 0) ||
      (two.wins || 0) - (one.wins || 0) ||
      (two.draws || 0) - (one.draws || 0) ||
      (one.losses || 0) - (two.losses || 0);
  }

  function rankTeams(tournament) {
    return rankTeamsOf(tournament, null);
  }

  function orderForPairing(tournament, ids) {
    const entrants = ids.filter(Boolean);
    if (entrants.length < 2) return entrants;
    if (normalizePairing(tournament.pairing, tournament.format) === 'points' && tournament.rounds?.length) {
      return rankTeamsOf(tournament, entrants).map(team => team.id);
    }
    return shuffled(entrants);
  }

  // --- Resultados ---

  function toScore(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value.trim()))) return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    return Number.isInteger(number) && number >= 0 ? number : null;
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

  function optionalBestOf(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return undefined;
    const number = Number(value);
    return BEST_OF.includes(number) ? number : undefined;
  }

  function effectiveBestOf(tournament, round, match) {
    return optionalBestOf(match?.playedBestOf) ?? optionalBestOf(match?.bestOf) ??
      optionalBestOf(round?.bestOf) ?? normalizeBestOf(tournament.scoring?.bestOf);
  }

  function matchStarted(match) {
    if (match.places) return true;
    return !match.bye && (!!match.winnerId || !!match.draw || !!match.apiStartedAt ||
      !!match.apiGames?.length || !!match.scores?.some(score => score > 0));
  }

  function preserveSeries(tournament, rounds = tournament.rounds || []) {
    rounds.forEach(round => round.matches.forEach(match => {
      if (matchStarted(match)) match.playedBestOf = effectiveBestOf(tournament, round, match);
    }));
  }

  function setRoundBestOf(tournament, roundIndex, value) {
    const round = tournament.rounds?.[roundIndex];
    if (!round || roundLocked(tournament, roundIndex)) return false;
    if (value !== '' && !optionalBestOf(value)) return false;
    preserveSeries(tournament, [round]);
    round.bestOf = optionalBestOf(value);
    return true;
  }

  function setMatchBestOf(tournament, roundIndex, matchIndex, value) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye || matchStarted(match) || roundLocked(tournament, roundIndex)) return false;
    if (value !== '' && !optionalBestOf(value)) return false;
    match.bestOf = optionalBestOf(value);
    return true;
  }

  function setScore(tournament, roundIndex, matchIndex, first, second) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye || !match.teamIds[1]) return false;
    const bestOf = effectiveBestOf(tournament, round, match);
    const target = seriesTarget(bestOf);
    const one = toScore(first);
    const two = toScore(second);
    if (one === null || two === null || one > target || two > target || (one === target && two === target)) return false;
    const draw = one === two && allowsDraw(tournament, round);
    const winnerId = one === target ? match.teamIds[0] : two === target ? match.teamIds[1] : null;
    // Rounds already used for seeding can only receive corrections that preserve the outcome.
    if (roundLocked(tournament, roundIndex) && (winnerId !== match.winnerId || draw !== !!match.draw)) return false;
    const empty = one === 0 && two === 0 && !draw;
    Object.assign(match, { playedBestOf: empty && !match.apiStartedAt && !match.apiGames?.length ? undefined : bestOf,
      scores: empty ? [null, null] : [one, two], draw, winnerId });
    updateRecords(tournament);
    return true;
  }

  function setWinner(tournament, roundIndex, matchIndex, winnerId) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye || !match.teamIds[0] || !match.teamIds[1] ||
        !winnerId || !match.teamIds.includes(winnerId)) return false;
    if (roundLocked(tournament, roundIndex)) return false;
    match.playedBestOf = effectiveBestOf(tournament, round, match);
    const target = seriesTarget(match.playedBestOf);
    match.winnerId = winnerId;
    match.draw = false;
    match.scores = match.teamIds[0] === winnerId ? [target, 0] : [0, target];
    updateRecords(tournament);
    return true;
  }

  function clearWinner(tournament, roundIndex, matchIndex) {
    const round = tournament.rounds?.[roundIndex];
    const match = round?.matches?.[matchIndex];
    if (!match || match.bye || (!match.winnerId && !match.draw && !match.scores?.some(Number.isFinite))) return false;
    if (roundLocked(tournament, roundIndex)) return false;
    match.winnerId = null;
    match.draw = false;
    match.scores = [null, null];
    delete match.playedBestOf;
    delete match.apiStartedAt;
    delete match.apiRosters;
    delete match.apiMode;
    delete match.apiMap;
    delete match.apiGames;
    updateRecords(tournament);
    return true;
  }

  function affectedRounds(tournament, roundIndex) {
    const format = normalizeFormat(tournament.format);
    const round = tournament.rounds?.[roundIndex];
    if (!round || round.isBronze || format === 'roundrobin') return [];
    if (format === 'groups' && round.phase === 'groups') {
      return tournament.rounds.filter(item => item.phase === 'playoffs');
    }
    if (round.isFinal && format !== 'double') return [];
    return tournament.rounds.slice(roundIndex + 1);
  }

  function correctResult(tournament, roundIndex, matchIndex, kind, value) {
    const source = tournament.rounds?.[roundIndex]?.matches?.[matchIndex];
    if (!source || source.bye || !source.teamIds?.[1]) return false;
    const draft = structuredClone(tournament);
    const originalRounds = draft.rounds;
    const affected = affectedRounds(draft, roundIndex);
    draft.rounds = originalRounds.filter(round => !affected.includes(round));
    const match = draft.rounds[roundIndex].matches[matchIndex];
    const previous = { scores: source.scores?.slice() || [null, null], winnerId: source.winnerId || null,
      draw: !!source.draw, at: new Date().toISOString() };
    let valid = false;
    if (kind === 'clear') valid = clearWinner(draft, roundIndex, matchIndex);
    if (kind === 'winner') valid = setWinner(draft, roundIndex, matchIndex, value);
    if (kind === 'score' && Array.isArray(value)) valid = setScore(draft, roundIndex, matchIndex, ...value);
    if (!valid) return false;
    const sameOutcome = match.winnerId === previous.winnerId && !!match.draw === previous.draw;
    if (sameOutcome && match.scores.every((score, index) => score === previous.scores[index])) return false;
    if (previous.scores.some(Number.isFinite) || previous.winnerId || previous.draw) {
      match.resultHistory = [...(source.resultHistory || []), previous].slice(-30);
    }
    if (sameOutcome) draft.rounds = originalRounds;
    else if (affected.length) {
      const lastWinners = draft.rounds.findLast(round => round.bracket === 'winners');
      if (lastWinners && !draft.rounds.slice(draft.rounds.indexOf(lastWinners) + 1)
        .some(round => round.bracket === 'losers')) lastWinners.losersHandled = false;
      advanceRound(draft, roundIndex);
    }
    tournament.rounds = draft.rounds;
    updateRecords(tournament);
    return true;
  }

  function matchDecided(match, allowDraws) {
    if (match && Object.hasOwn(match, "places")) return ffa.validPlaces(match.places,match.teamIds.length);
    if (!match) return false;
    if (match.bye) return !!match.teamIds?.[0] && !match.teamIds?.[1];
    const [first, second] = match.teamIds || [];
    if (!first || !second || first === second) return false;
    const [a, b] = Array.isArray(match.scores) ? match.scores : [];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return false;
    const playedBestOf = optionalBestOf(match.playedBestOf);
    if (a === b) return !!allowDraws && match.draw === true &&
      (playedBestOf ? a < seriesTarget(playedBestOf) : a > 0);
    if (playedBestOf && Math.max(a, b) !== seriesTarget(playedBestOf)) return false;
    return match.winnerId === (a > b ? first : second);
  }

  function restoreResults(tournament) {
    if (tournament.format === 'ffa') return ffa.records(tournament);
    const teams = new Set(tournament.teams.map(team => team.id));
    const obsolete = new Set();
    for (const [roundIndex, round] of (tournament.rounds || []).entries()) for (const match of round.matches) {
      if (obsolete.has(round)) continue;
      const [first, second] = match.teamIds;
      if (teams.has(first) && !second && match.bye) {
        Object.assign(match, { winnerId: first, draw: false, scores: [null, null] });
        continue;
      }
      const scores = Array.isArray(match.scores) ? match.scores : [];
      const [a, b] = scores;
      const target = seriesTarget(effectiveBestOf(tournament, round, match));
      // Older snapshots can contain an empty 0–0. Saving an actual 0–0 draw freezes its series.
      const hasScore = a > 0 || b > 0 || (match.draw === true && !!optionalBestOf(match.playedBestOf));
      const valid = first !== second && teams.has(first) && teams.has(second) &&
        Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 &&
        hasScore && a <= target && b <= target && (a !== target || b !== target);
      const previousWinner = match.winnerId;
      const previousDraw = match.draw;
      match.bye = false;
      match.winnerId = valid && a === target ? first : valid && b === target ? second : null;
      match.draw = valid && a === b && allowsDraw(tournament, round);
      if (!valid) match.scores = [null, null];
      if ((previousWinner && previousWinner !== match.winnerId) || (previousDraw && !match.draw)) {
        affectedRounds(tournament, roundIndex).forEach(item => obsolete.add(item));
      }
    }
    if (obsolete.size) {
      tournament.rounds = tournament.rounds.filter(round => !obsolete.has(round));
      const last = tournament.rounds.findLast(round => round.bracket === 'winners');
      if (last && !tournament.rounds.slice(tournament.rounds.indexOf(last) + 1)
        .some(round => round.bracket === 'losers')) last.losersHandled = false;
    }
    updateRecords(tournament);
  }

  function matchStatus(tournament, round, match) {
    if (match.bye) return 'Pase directo';
    if (matchDecided(match, allowsDraw(tournament, round))) return 'Finalizado';
    if (match.teamIds[1] && matchStarted(match)) return 'En curso';
    return 'Pendiente';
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
    if (!round.matches.length || !round.matches.every(match => matchDecided(match, false))) return null;
    const next = createSeededNextRound(orderForPairing(tournament, round.matches.map(match => match.winnerId)));
    if (!next?.matches.length) return null;
    if (round.phase === 'playoffs') next.phase = 'playoffs';
    rounds.push(next);
    if (round.name === 'SEMIFINALES' && round.matches.length === 2 && round.matches.every(match => match.teamIds[1])) {
      const losers = round.matches.map(match => match.teamIds.find(id => id !== match.winnerId));
      const bronze = createBronzeRound(losers);
      if (bronze) {
        bronze.phase = round.phase;
        rounds.push(bronze);
      }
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
    const final = rounds.find(round => round.bracket === 'final');
    if (final) {
      const match = final.matches[0];
      if (!final.requiresReset || !match.winnerId || match.winnerId === match.teamIds[0] ||
          rounds.some(round => round.bracket === 'reset')) return null;
      const reset = { name: 'DESEMPATE DE LA FINAL', bracket: 'reset', teamCount: 2,
        matches: [makeMatch(match.teamIds, { bracket: 'reset' })], seeded: true, isFinal: true };
      rounds.push(reset);
      return reset;
    }
    const winnersRounds = rounds.filter(round => round.bracket === 'winners');
    const losersRounds = rounds.filter(round => round.bracket === 'losers');
    const lastWinners = winnersRounds[winnersRounds.length - 1];
    if (!lastWinners || !lastWinners.matches.length) return null;
    if (!lastWinners.matches.every(match => matchDecided(match, false))) return null;
    const lastLosers = losersRounds[losersRounds.length - 1];
    if (lastLosers && !lastLosers.matches.every(match => matchDecided(match, false))) return null;

    const winnersAlive = lastWinners.matches.map(match => match.winnerId).filter(Boolean);
    const losersAlive = lastLosers ? lastLosers.matches.map(match => match.winnerId).filter(Boolean) : [];
    const pendingLosers = lastWinners.losersHandled
      ? []
      : lastWinners.matches.map(match => match.teamIds.find(id => id !== match.winnerId)).filter(Boolean);

    if (pendingLosers.length) {
      const entrants = [...losersAlive, ...pendingLosers];
      if (entrants.length) {
        const round = { name: `REPESCA ${losersRounds.length + 1}`, bracket: 'losers', teamCount: entrants.length,
          matches: pairUp(orderForPairing(tournament, entrants)), seeded: true };
        lastWinners.losersHandled = true;
        rounds.push(round);
        updateRecords(tournament);
        return round;
      }
    }

    if (lastWinners.matches.length > 1) {
      const next = createSeededNextRound(orderForPairing(tournament, winnersAlive));
      if (next) {
        if (next.matches.length === 1) { next.name = 'FINAL DE GANADORES'; next.isFinal = false; }
        rounds.push(next);
        updateRecords(tournament);
        return next;
      }
    }

    if (losersAlive.length > 1) {
      const round = { name: `REPESCA ${losersRounds.length + 1}`, bracket: 'losers', teamCount: losersAlive.length,
        matches: pairUp(orderForPairing(tournament, losersAlive)), seeded: true };
      rounds.push(round);
      updateRecords(tournament);
      return round;
    }

    if (winnersAlive.length && losersAlive.length && !rounds.some(round => round.bracket === 'final')) {
      const final = { name: 'GRAN FINAL', bracket: 'final', teamCount: 2, matches: [makeMatch([winnersAlive[0], losersAlive[0]], { bracket: 'final' })], seeded: true, isFinal: true, requiresReset: rulesEngine.rules(tournament.rules).resetFinal };
      rounds.push(final);
      updateRecords(tournament);
      return final;
    }
    return null;
  }

  function advanceRound(tournament, roundIndex) {
    if (tournament.format === 'ffa') return ffa.advance(tournament);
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
      if (round.bracket === 'reset') return null;
      if (round.bracket === 'final') return round.requiresReset &&
        round.matches[0].winnerId === round.matches[0].teamIds[1] ? 'DESEMPATE DE LA FINAL' : null;
      return 'SIGUIENTE RONDA';
    }
    if (format === 'swiss') {
      if (rounds.length >= swissRoundLimit(tournament)) return null;
      return `RONDA ${rounds.length + 1}`;
    }
    if (format === 'groups' && !rounds.some(item => item.phase === 'playoffs')) {
      const groupRounds = rounds.filter(item => item.phase === 'groups');
      return groupRounds.length && groupRounds.every(item => item.matches.every(match => matchDecided(match, true)))
        ? 'PLAYOFFS' : null;
    }
    if (round.isFinal) return null;
    if (round.matches.length <= 1) return null;
    return roundName(round.matches.length);
  }

  function championOf(tournament) {
    if (tournament.format === 'ffa') {
      const last = tournament.rounds.at(-1);
      if (!last || !last.matches.every(m=>m.places)) return null;
      const config = ffa.config(tournament.ffa);
      if (tournament.rounds.length < config.rounds && last.matches.flatMap(m=>m.places.filter(p=>p<=config.qualify)).length >= 2) return null;
      const [top,next] = ffa.standings(tournament); return next?.position === 1 ? null : top;
    }
    const rounds = tournament.rounds || [];
    const format = normalizeFormat(tournament.format);
    const final = rounds.find(round => {
      const match = round.matches[0];
      if (!round.isFinal || !matchDecided(match, false) || round.isBronze) return false;
      if (format !== 'double') return true;
      return round.bracket === 'reset' || (round.bracket === 'final' &&
        (!round.requiresReset || match.winnerId === match.teamIds[0]));
    });
    if (final) return tournament.teams.find(team => team.id === final.matches[0].winnerId) || null;
    if (format === 'swiss' && rounds.length < swissRoundLimit(tournament)) return null;
    if (format !== 'roundrobin' && format !== 'swiss' &&
        !(format === 'groups' && tournament.teams.length < 4)) return null;
    const decided = rounds.length > 0 && rounds.every(round => round.matches.every(match => matchDecided(match, true)));
    if (!decided) return null;
    const played = rounds.some(round => round.matches.some(match => match.winnerId || match.draw));
    if (!played) return null;
    const [top, next] = rankTeams(tournament);
    return top && (!next || rankingComparator(tournament)(top, next) !== 0) ? top : null;
  }

  function prepareRounds(tournament) {
    if (tournament.format === 'ffa') return ffa.prepare(tournament,shuffled(tournament.teams.map(team=>team.id)));
    const format = normalizeFormat(tournament.format);
    const ids = (tournament.teams || []).map(team => team.id);
    tournament.groups = undefined;
    if (ids.length < 2) {
      tournament.rounds = [];
      return tournament.rounds;
    }
    if (format === 'roundrobin') tournament.rounds = createRoundRobinRounds(ids);
    else if (format === 'groups') tournament.rounds = createGroupRounds(tournament);
    else if (format === 'swiss') {
      tournament.rounds = [];
      const first = createSwissRound(tournament);
      tournament.rounds = first ? [first] : [];
    } else {
      const configured = rulesEngine.rules(tournament.rules).seeds;
      const seedSet = new Set(configured);
      const valid = new Set(ids);
      const ranked = [...configured.filter(id => valid.has(id)), ...ids.filter(id => !seedSet.has(id))];
      let first;
      if (configured.length) {
        // Standard reflected seed order: 1–8, 4–5, 2–7, 3–6.
        let positions = [1,2];
        while (positions.length < ranked.length) {
          const sum = 2 * positions.length + 1;
          positions = positions.flatMap(seed => [seed,sum-seed]);
        }
        first = createSeededRound(ranked);
        first.matches = [];
        for (let i=0; i<positions.length; i+=2) {
          let a = ranked[positions[i]-1], b = ranked[positions[i+1]-1];
          if (!a) [a,b] = [b,a];
          first.matches.push(makeMatch([a,b || null],{ bye:!b }));
        }
      } else first = createInitialRound(ids);
      if (format === 'double' && first?.isFinal) {
        first.name = 'FINAL DE GANADORES';
        first.isFinal = false;
      }
      tournament.rounds = first ? [first] : [];
    }
    updateRecords(tournament);
    return tournament.rounds;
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
    match.playedBestOf = effectiveBestOf(tournament, tournament.rounds[roundIndex], match);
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
    if (!one || !two) {
      root.textContent = 'Este enfrentamiento ya no está disponible.';
      return;
    }
    const api = options.api;
    const candidates = api ? battleCandidates(tournament, match, api) : [];
    const battle = candidates[0]?.battle;
    const reviewLocked = roundLocked(tournament, roundIndex) || match.winnerId || match.draw || !options.onApiConfirm;
    const games = match.apiGames || [];
    const tally = match.teamIds.map(id => games.filter(game => game.winnerId === id).length);
    const review = !api || !tournament.startedAt || reviewLocked || (!match.apiStartedAt && !options.onApiStart) ? '' : !match.apiStartedAt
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
    const rosterTeams = [one, two];
    const customNames = new Map();
    for (const team of rosterTeams) {
      (team.playerTags || []).forEach((tag, index) => {
        if (tag && team.players?.[index]) customNames.set(tag.replace(/^#/, '').toUpperCase(), team.players[index]);
      });
    }
    const displayPlayerName = player => customNames.get(String(player.tag || '').replace(/^#/, '').toUpperCase()) || player.name || 'Jugador';
    const groupNames = [one.name, two.name];
    const configured = !!options.apiConfigured;
    const emptyTitle = options.trackingError ? 'No se pudo consultar la API' : configured ? 'Esperando datos de la API' : 'API sin conectar';
    const emptyMessage = options.trackingError || (configured
      ? 'No se ha encontrado en el historial una batalla entre estos dos equipos. Los datos aparecerán cuando la partida esté registrada en Brawl Stars.'
      : 'Comprueba la conexión en Equipos → Probar tag.');
    const meta = battle
      ? '<div class="match-api-meta"><span><small>MODO</small><strong>' + escape(displayMode(battle.mode)) + '</strong></span><span><small>MAPA</small><strong>' + escape(battle.map || 'Sin datos') + '</strong></span><span><small>HISTORIAL</small><strong>' + escape(api.formatBattleTime(battle.battleTime)) + '</strong></span></div>'
      : '<div class="match-api-empty"><strong>' + escape(emptyTitle) + '</strong><p>' + escape(emptyMessage) + '</p></div>';
    const players = groups.map((group, groupIndex) => '<section class="match-player-team"><h3>' + escape(groupNames[groupIndex] || (groupIndex === 0 ? one.name : two.name)) + '</h3>' +
      (group.length ? group.map(player => '<div class="match-player"><span>' + escape(displayPlayerName(player)) + (player.isStarPlayer ? '<b class="star-player-badge" title="Jugador estrella">★ ESTELAR</b>' : '') + '</span><small>' + escape(player.tag || '') + '</small><strong>' + escape(withoutAccents(player.brawler || 'Brawler sin datos')) + '</strong></div>').join('') : '<p class="match-no-players">Sin jugadores registrados en la API.</p>') + '</section>').join('');
    const seeded = roundLocked(tournament, roundIndex);
    const locked = !options.onScoreSaved || (seeded && !options.canCorrect);
    const winnerLocked = locked || (seeded && !options.canCorrect);
    const bestOf = effectiveBestOf(tournament, round, match);
    const target = seriesTarget(bestOf);
    const matchSeries = options.onBestOfSaved
      ? '<label class="field-label">Serie del enfrentamiento <select class="name-input" data-match-bestof ' +
        (matchStarted(match) || roundLocked(tournament, roundIndex) ? 'disabled' : '') + '>' +
        bestOfOptions(match.bestOf, 'Heredar (BO' + effectiveBestOf(tournament, round) + ')') + '</select></label>'
      : '';
    const winnerChoice = !options.onWinnerSelected ? '' : '<section class="winner-choice"><div class="winner-choice-heading">' +
      (match.winnerId ? 'CAMBIAR GANADOR' : 'ELEGIR GANADOR') + '</div><div class="winner-choice-buttons">' +
      [one, two].map(team => '<button type="button" class="winner-choice-button' + (match.winnerId === team.id ? ' selected' : '') + '" data-winner-id="' + escape(team.id) + '" ' + (winnerLocked ? 'disabled' : '') + '>' + escape(team.name) + (match.winnerId === team.id ? ' ✓' : '') + '</button>').join('') +
      '</div><button type="button" class="winner-choice-reset" data-clear-winner ' + (!match.scores?.some(Number.isFinite) || winnerLocked ? 'disabled' : '') + '>DESHACER RESULTADO</button></section>';
    const drawHint = seeded ? 'Si cambia el ganador, revisa los cruces posteriores antes de guardar.' : roundAllowsDraw(tournament, round)
      ? 'Marca el mismo marcador en los dos lados para declarar empate.'
      : 'Un marcador igualado queda pendiente hasta que un equipo gane la serie.';
    const scoreEditor = '<section class="winner-choice match-score-editor"><div class="winner-choice-heading">MARCADOR · MEJOR DE ' + bestOf + '</div>' + matchSeries +
      '<div class="match-score-inputs"><label><span>' + escape(one.name) + '</span><input type="number" min="0" max="' + target + '" step="1" inputmode="numeric" value="' + escape(match.scores?.[0] ?? '') + '" data-score-index="0" ' + (locked ? 'disabled' : '') + '></label>' +
      '<b aria-hidden="true">–</b>' +
      '<label><span>' + escape(two.name) + '</span><input type="number" min="0" max="' + target + '" step="1" inputmode="numeric" value="' + escape(match.scores?.[1] ?? '') + '" data-score-index="1" ' + (locked ? 'disabled' : '') + '></label></div>' +
      (locked ? '' : '<button type="button" class="winner-choice-reset" data-save-score>GUARDAR MARCADOR</button>') +
      '<small>' + escape(drawHint) + ' Gana quien llegue a ' + target + '.</small></section>';
    const history = match.resultHistory?.length ? '<section class="winner-choice"><div class="winner-choice-heading">RESULTADOS ANTERIORES</div>' +
      match.resultHistory.slice().reverse().map(item => '<p>' + escape(item.scores?.some(Number.isFinite) ? item.scores.join(' – ') : 'Sin marcador') +
        ' · ' + escape(teamById(item.winnerId)?.name || (item.draw ? 'Empate' : 'Pendiente')) + '</p>').join('') + '</section>' : '';
    root.innerHTML = history + '<div class="match-detail-versus"><span>' + escape(one.name) + '</span><b>VS</b><span>' + escape(two.name) + '</span></div>' + winnerChoice + scoreEditor + review + confirmed + (api ? meta : '') +
      (api ? '<div class="match-api-source">' + (battle ? 'Posible partida del cruce · pendiente de revisión' : 'Selecciones y jugador estrella pendientes de los datos de la partida') + '</div>' : '') +
      '<div class="match-player-grid">' + players + '</div>';
    if (!locked) {
      root.querySelectorAll('[data-score-index]').forEach(input => {
        const controls = document.createElement('span');
        controls.className = 'score-step-controls';
        for (const [step, label] of [[-1, 'Disminuir'], [1, 'Aumentar']]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = step > 0 ? '+' : '−';
          button.setAttribute('aria-label', label + ' marcador de ' + (input.dataset.scoreIndex === '0' ? one.name : two.name));
          button.addEventListener('click', () => {
            const current = input.value === '' ? 0 : Number(input.value);
            input.value = String(Math.max(0, Math.min(target, current + step)));
          });
          controls.append(button);
        }
        input.insertAdjacentElement('afterend', controls);
      });
    }
    root.querySelector('[data-match-bestof]')?.addEventListener('change', event => options.onBestOfSaved(event.target.value));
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

  function bestOfOptions(selected, inherited) {
    return (inherited ? '<option value="">' + inherited + '</option>' : '') +
      BEST_OF.map(value => '<option value="' + value + '"' + (value === selected ? ' selected' : '') +
        '>BO' + value + '</option>').join('');
  }

  function connections(tournament) {
    const format = normalizeFormat(tournament.format);
    if (format === 'roundrobin' || format === 'swiss') return [];
    const recent = new Map();
    const edges = [];
    for (const [index, round] of (tournament.rounds || []).entries()) {
      if (format === 'groups' && round.phase !== 'playoffs') continue;
      for (const match of round.matches) for (const teamId of match.teamIds.filter(Boolean)) {
        const from = recent.get(teamId);
        if (!from) continue;
        const passed = from.winnerId === teamId;
        const canFeed = round.isBronze ? !passed :
          passed || (format === 'double' && (round.bracket === 'losers' || round.bracket === 'reset'));
        if (canFeed) edges.push({ from: from.id, to: match.id, span: index - from.index, passed });
      }
      if (round.isBronze) continue;
      for (const match of round.matches) {
        if (!matchDecided(match, false)) continue;
        for (const teamId of match.teamIds.filter(Boolean)) {
          recent.set(teamId, { id: match.id, index, winnerId: match.winnerId });
        }
      }
    }
    return edges;
  }

  function bracketLayout(tournament) {
    const format = normalizeFormat(tournament.format);
    const rounds = [...(tournament.rounds || [])];
    const edges = connections(tournament);
    const treeStart = format === 'knockout' ? 0 : format === 'groups'
      ? rounds.findIndex(round => round.phase === 'playoffs') : -1;
    if (treeStart < 0 || !rounds.length) return { rounds, edges, treeStart };

    let previous = rounds.at(-1);
    while (!previous.isFinal && !previous.isBronze && previous.matches.length > 1) {
      const teamCount = previous.matches.length;
      const matches = [];
      for (let index = 0; index + 1 < teamCount; index += 2) {
        const id = 'preview-' + rounds.length + '-' + index;
        matches.push({ id, teamIds: [null, null] });
        for (const source of previous.matches.slice(index, index + 2)) {
          edges.push({ from: source.id, to: id, span: 1, passed: true, provisional: true });
        }
      }
      previous = { name: roundName(teamCount), teamCount, matches, preview: true,
        isFinal: teamCount === 2, phase: previous.phase };
      rounds.push(previous);
    }
    return { rounds, edges, treeStart };
  }

  function hasMatchActivity(tournament) {
    return (tournament.rounds || []).some(round =>
      round.matches.some(match => matchStarted(match) || match.resultHistory?.length));
  }

  function connectionPath(x1, y1, x2, y2, detour) {
    const mid = (x1 + x2) / 2;
    if (detour === undefined) return `M${x1} ${y1} H${mid} V${y2} H${x2}`;
    return `M${x1} ${y1} h9 V${detour} H${x2 - 9} V${y2} H${x2}`;
  }

  function render(tournament, area, options) {
    area.onsubmit = null;
    if (tournament.format === 'ffa') return ffa.render(tournament,area,options);
    area.bracketObserver?.disconnect();
    const escape = options.escapeHtml;
    const format = normalizeFormat(tournament.format);
    if (!tournament.teams.length) {
      area.innerHTML = '<div class="empty-state"><strong>Tu bracket empieza con los equipos</strong>Añade participantes desde el menú Equipos.</div>';
      return;
    }
    if (!options.readOnly && !(tournament.rounds || []).length) {
      prepareRounds(tournament);
      if ((tournament.rounds || []).length) options.save();
    }
    const rounds = tournament.rounds || [];
    if (!rounds.length) {
      area.innerHTML = '<div class="empty-state"><strong>Hace falta al menos 2 equipos</strong>Añade otro equipo para sortear el bracket.</div>';
      return;
    }
    const teams = new Map(tournament.teams.map(team => [team.id, team]));
    const champion = championOf(tournament);
    const windowed = ['roundrobin','groups'].includes(format) && rounds.reduce((sum,r)=>sum+r.matches.length,0)>1024;
    const start = windowed ? Math.min(rounds.length-1,area.roundOffset || 0) : 0;
    const { rounds: visibleRounds, edges, treeStart } = windowed ? { rounds:[rounds[start]],edges:[],treeStart:-1 } : bracketLayout(tournament);
    const compact = format === 'knockout' && options.compact;
    const columns = visibleRounds.map((round, index) => {
      const roundIndex = start+index;
      const inTree = treeStart >= 0 && roundIndex >= treeStart && !round.isBronze;
      const step = inTree ? rounds[treeStart].matches.length / round.matches.length : 1;
      const cards = round.matches.map((match, matchIndex) => {
        const one = teams.get(match.teamIds[0]);
        const two = teams.get(match.teamIds[1]);
        const label = match.isBronze ? 'PARTIDO POR EL BRONCE' : round.name;
        const title = one && two ? one.name + ' vs ' + two.name : (one?.name || 'Partido');
        const loserId = match.winnerId && two ? match.teamIds.find(id => id !== match.winnerId) : null;
        const animations = options.animation || {};
        const fresh = roundIndex >= (animations.newFrom ?? Infinity);
        const scored = animations.matchIds?.has(match.id);
        const cardClass = 'match' + (round.preview ? ' match-preview' : fresh ? ' match-enter' : '') + (scored ? ' match-scored' : '') + (round.isFinal ? ' final-card' : '') + (match.isBronze ? ' bronze-card' : '') + (!two && match.bye ? ' bye-match' : '') + (match.draw ? ' draw-match' : '');
        const teamRow = team => {
          const isWinner = !match.bye && team && match.winnerId === team.id;
          const crown = isWinner ? '<img class="winner-crown" src="./assets/corona-estelar.png" alt="" aria-hidden="true">' : '';
          const score = team ? match.scores?.[match.teamIds.indexOf(team.id)] : null;
          const name = team?.name || 'Por decidir';
          const shortName = Array.from(name.trim()).length <= 5;
          return '<div class="team-row' + (isWinner ? ' winner' : '') + (team && loserId === team.id ? ' eliminated' : '') +
            '"><span class="team-name' + (shortName ? ' team-name-short' : '') + '"><span>' + escape(name) + '</span>' + crown + '</span>' +
            (Number.isInteger(score) ? '<b class="team-score">' + score + '</b>' : '') + '</div>';
        };
        const score = match.scores?.some(Number.isFinite) ? match.scores.join(' – ') : '';
        const status = round.preview ? 'Por sortear' : matchStatus(tournament, round, match);
        const assigned = options.assigned?.includes(match.id);
        const hint = [status, match.draw ? 'Empate' : '',
          score ? 'Marcador ' + score : ''].filter(Boolean).join(' · ');
        const bestOf = effectiveBestOf(tournament, round, match);
        const series = two && !round.preview && bestOf > 1 ? 'BO' + bestOf : '';
        const kicker = compact ? series : label + (series ? ' · ' + series : '');
        return '<article class="' + cardClass + '" data-match-id="' + escape(match.id) + '" ' + (two && !round.preview ? 'role="button" tabindex="0" data-round-index="' + roundIndex + '" data-match-index="' + matchIndex + '" aria-label="Ver detalles: ' + escape(title) + '"' : 'aria-disabled="true"') + '>' +
          (kicker ? '<div class="match-kicker">' + escape(kicker) + '</div>' : '') + teamRow(one) + (two ? teamRow(two) : match.bye ? '<div class="team-row bye-label">PASA DIRECTAMENTE</div>' : '<div class="team-row">Por decidir</div>') +
          (match.bye ? '' : '<div class="match-hint">' + (assigned ? '<span>Asignado a ti</span> · ' : '') +
            escape(hint) + '</div>') + '</article>';
      }).join('');
      const label = nextRoundLabel(tournament, round);
      const advanceText = !options.readOnly && label
        ? (format === 'swiss' ? 'GENERAR ' + label : format === 'double' ? 'GENERAR ' + label : format === 'groups' && label === 'PLAYOFFS' ? 'CERRAR GRUPOS Y GENERAR PLAYOFFS' : 'PASAR A ' + label)
        : null;
      const advanceButton = advanceText ? '<button type="button" class="advance-round" data-advance-round="' + roundIndex + '">' + escape(advanceText) + '</button>' : '';
      const spacing = inTree ? ' round-tree" style="--round-step:' + step : '';
      return '<section class="round' + spacing + '"><h3>' + escape(round.name) + '</h3>' +
        (round.pairingNote ? '<p>' + escape(round.pairingNote) + '</p>' : '') + cards + advanceButton + '</section>';
    });
    const gridMarkup = '<div class="bracket-grid' + (treeStart >= 0 ? ' bracket-grid-tree' : '') +
      '" style="grid-template-columns:repeat(' + visibleRounds.length + ',var(--match-width))">' + columns.join('') + '</div>';
    const trophy = champion ? '<div class="champion' + (options.animation?.champion ? ' champion-reveal' : '') +
      '"><span class="eyebrow">CAMPEÓN</span><strong>' + escape(champion.name) + '</strong></div>' : '';
    const layoutKey = [compact,treeStart,windowed,start,columns.length,trophy].join('|');
    let grid = area.querySelector('.bracket-grid');
    if (grid && area.layoutKey === layoutKey) {
      const current = grid.querySelectorAll('section.round');
      columns.forEach((markup,index) => {
        if (area.columnMarkup[index] === markup) return;
        const template = document.createElement('template'); template.innerHTML = markup;
        const replacement = template.content.firstElementChild, section = current[index];
        // Preserve the actual DOM and keyboard focus for unchanged matches in this round.
        const old = new Map([...section.querySelectorAll('[data-match-id]')].map(card => [card.dataset.matchId,card]));
        for (const card of replacement.querySelectorAll('[data-match-id]')) {
          const previous=old.get(card.dataset.matchId);
          if(previous?.isEqualNode(card))card.replaceWith(previous);
        }
        section.replaceWith(replacement);
      });
    } else {
      area.innerHTML = compact ? '<div class="bracket-overview">' + gridMarkup + trophy + '</div>' : gridMarkup + trophy;
      if (windowed) {
        const label=document.createElement('label'), picker=document.createElement('select');
        label.textContent='Mostrar ronda '; picker.className='name-input';
        rounds.forEach((round,index)=>picker.add(new Option(round.name,String(index),false,index===start)));
        picker.onchange=()=>{area.roundOffset=Number(picker.value);render(tournament,area,options);};
        label.append(picker);area.prepend(label);
      }
      grid = area.querySelector('.bracket-grid');
    }
    area.layoutKey=layoutKey;area.columnMarkup=columns;
    const svgNS = 'http://www.w3.org/2000/svg';
    const cards = new Map([...grid.querySelectorAll('[data-match-id]')].map(node => [node.dataset.matchId, node]));
    if (edges.some(edge => edge.span > 1)) grid.classList.add('bracket-grid-detours');
    function drawConnections() {
      grid.querySelector('.bracket-lines')?.remove();
      if (!edges.length || !grid.clientWidth) return;
      const svg = document.createElementNS(svgNS, 'svg');
      svg.classList.add('bracket-lines');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('width', String(grid.clientWidth));
      svg.setAttribute('height', String(grid.clientHeight));
      grid.prepend(svg);
      const screenToSvg = svg.getScreenCTM()?.inverse();
      if (!screenToSvg) return;
      const bounds = new Map(Array.from(cards, ([id, card]) => [id, card.getBoundingClientRect()]));
      let lane = 0;
      for (const edge of edges) {
        const from = bounds.get(edge.from), to = bounds.get(edge.to);
        if (!from || !to) continue;
        const path = document.createElementNS(svgNS, 'path');
        const detour = edge.span > 1 ? grid.clientHeight - 14 - 5 * (lane++ % 8) : undefined;
        const start = new DOMPoint(from.left + from.width * (detour === undefined ? .85 : 1),
          from.top + from.height / 2).matrixTransform(screenToSvg);
        const end = new DOMPoint(to.left + (detour === undefined ? to.width * .16 : 0),
          to.top + to.height / 2).matrixTransform(screenToSvg);
        path.setAttribute('d', connectionPath(start.x, start.y, end.x, end.y, detour));
        if (edge.provisional) path.classList.add('bracket-line-provisional');
        else if (!edge.passed) path.classList.add('bracket-line-loser');
        svg.append(path);
      }
    }
    drawConnections();
    area.drawConnections = drawConnections;
    area.bracketObserver = new ResizeObserver(drawConnections);
    area.bracketObserver.observe(grid);
    const entering = [...grid.querySelectorAll('.match-enter')].flatMap(card => card.getAnimations());
    if (entering.length) {
      Promise.allSettled(entering.map(animation => animation.finished)).then(() => {
        if (grid.isConnected) drawConnections();
      });
    }
    area.onchange = event => {
      if (event.target.matches('[data-round-bestof]')) {
        options.onRoundBestOf?.(Number(event.target.dataset.roundBestof), event.target.value);
      }
    };
    area.onclick = event => {
      const advanceButton = event.target.closest('[data-advance-round]');
      if (advanceButton) {
        const previousCount = tournament.rounds.length;
        const next = advanceRound(tournament, Number(advanceButton.dataset.advanceRound));
        if (!next) return;
        options.save();
        options.toast('Comienza ' + next.name.toLowerCase());
        options.onUpdate({ newFrom: previousCount });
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
    setWinner, clearWinner, setScore, advanceRound, updateRecords, normalizeScoring, normalizeFormat, normalizePairing, normalizeBestOf,
    seriesTarget, rankTeams, rankTeamsOf, compareRecords, championOf, prepareRounds, matchDecided, restoreResults, matchStatus,
    roundLocked, affectedRounds, correctResult, battleCandidates, recordApiBattle, allowsDraw, matchStarted, preserveSeries,
    effectiveBestOf, optionalBestOf, setRoundBestOf, setMatchBestOf, bestOfOptions,
    FORMATS, PAIRING_MODES, BEST_OF, DEFAULT_SCORING, render, renderMatchDetails,
    connections, bracketLayout, connectionPath, hasMatchActivity, rankingComparator
  };
});

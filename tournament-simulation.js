(function (root) {
  'use strict';
  const engine = typeof module === 'object' ? require('./tournament-bracket') : root.TournamentBracket;
  const STORAGE = 'bracket-brawl-simulation-v1';

  function copy(tournament) {
    const isolated = structuredClone(tournament);
    isolated.trackingEnabled = false;
    isolated.apiBattles = [];
    isolated.teams.forEach(team => {
      team.playerTags = [];
      team.playerApiNames = [];
    });
    isolated.rounds.forEach(round => round.matches.forEach(match => {
      delete match.apiStartedAt;
      delete match.apiRosters;
      delete match.apiGames;
    }));
    return isolated;
  }

  function create(count, format, bestOf) {
    if (!Number.isInteger(count) || count < 2 || count > 32) throw new RangeError('Elige entre 2 y 32 equipos.');
    const tournament = {
      name: 'Modo simulación',
      teams: Array.from({ length: count }, (_, index) => ({
        id: 'sim-' + (index + 1), name: 'Equipo ' + (index + 1), players: [], playerTags: []
      })),
      rounds: [],
      format: engine.normalizeFormat(format),
      scoring: { ...engine.DEFAULT_SCORING, bestOf: engine.normalizeBestOf(bestOf) }
    };
    engine.prepareRounds(tournament);
    return tournament;
  }

  function nextMatch(tournament) {
    for (const [roundIndex, round] of tournament.rounds.entries()) {
      if (engine.roundLocked(tournament, roundIndex)) continue;
      const matchIndex = round.matches.findIndex(match => match.teamIds[1] && !engine.matchDecided(match, true));
      if (matchIndex >= 0) return { roundIndex, matchIndex };
    }
    return null;
  }

  function playMatch(tournament, roundIndex, matchIndex, random = Math.random) {
    const round = tournament.rounds[roundIndex];
    const match = round?.matches[matchIndex];
    if (!match?.teamIds[1] || engine.matchDecided(match, true)) return false;
    const target = engine.seriesTarget(engine.effectiveBestOf(tournament, round, match));
    const loser = Math.floor(random() * target);
    let scores = [target, loser];
    if (engine.allowsDraw(tournament, round) && random() < 0.18) scores = [loser, loser];
    else if (random() < 0.5) scores.reverse();
    return engine.setScore(tournament, roundIndex, matchIndex, ...scores);
  }

  function nextPlayable(tournament) {
    for (let count = 0; count < 128; count += 1) {
      const match = nextMatch(tournament);
      if (match) return match;
      if (!engine.advanceRound(tournament, tournament.rounds.length - 1)) return null;
    }
    throw new Error('La simulación no pudo completar el calendario.');
  }

  function play(tournament, mode) {
    if (tournament.format === 'ffa') {
      const ffa = globalThis.FreeForAll;
      for (let i=0;i<16;i++) {
        let round=tournament.rounds.at(-1);
        if (round?.matches.every(m=>m.places)) round=ffa.advance(tournament);
        if (!round) return;
        for (const [j,m] of round.matches.entries()) if (!m.places) {
          ffa.setPlaces(tournament,tournament.rounds.length-1,j,engine.shuffled(m.teamIds.map((_,k)=>k+1)));
          if (mode === 'match') return;
        }
        if (mode === 'round') return;
      }
      return;
    }
    const next = nextPlayable(tournament);
    if (!next) return;
    if (mode === 'match') {
      playMatch(tournament, next.roundIndex, next.matchIndex);
      return;
    }
    function finishRound(index) {
      tournament.rounds[index].matches.forEach((_match, matchIndex) => playMatch(tournament, index, matchIndex));
    }
    finishRound(next.roundIndex);
    if (mode === 'round') return;
    // The engine advances itself. A limit protects against accidental cyclic schedules.
    for (let count = 0; count < 128; count += 1) {
      const remaining = nextPlayable(tournament);
      if (!remaining) return;
      finishRound(remaining.roundIndex);
    }
    throw new Error('La simulación no pudo completar el calendario.');
  }

  const simulation = { STORAGE, copy, create, nextMatch, playMatch, play };
  if (typeof module === 'object') module.exports = simulation;
  else root.TournamentSimulation = simulation;
})(globalThis);

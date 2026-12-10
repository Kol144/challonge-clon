'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Bracket = require('./tournament-bracket');

function makeTournament(count) {
  const teams = Array.from({ length: count }, (_, index) => {
    const id = 't' + (index + 1);
    return { id, name: 'Equipo ' + (index + 1), players: [], playerTags: [], wins: 0, losses: 0, points: 0 };
  });
  return { id: 'torneo', name: 'Torneo de prueba', teams, rounds: [] };
}

function decideRound(tournament, roundIndex, pick = 0) {
  for (const [index, match] of tournament.rounds[roundIndex].matches.entries()) {
    if (match.winnerId) continue;
    assert.equal(Bracket.setWinner(tournament, roundIndex, index, match.teamIds[pick]), true);
  }
}

test('crea la primera ronda con BYE y ganador automático para participantes impares', () => {
  const round = Bracket.createInitialRound(['a', 'b', 'c', 'd', 'e']);
  assert.equal(round.teamCount, 8);
  assert.equal(round.matches.length, 4);
  assert.equal(round.matches.filter(match => match.bye).length, 3);
  for (const match of round.matches) {
    if (match.bye) assert.equal(match.winnerId, match.teamIds[0]);
  }
  assert.equal(Bracket.createInitialRound(['solo']), null);
});

test('bloquea la edición de una ronda cuando ya existe la siguiente', () => {
  const tournament = makeTournament(4);
  tournament.rounds = [Bracket.createInitialRound(tournament.teams.map(team => team.id))];
  decideRound(tournament, 0);
  const next = Bracket.advanceRound(tournament, 0);
  assert.ok(next);
  const first = tournament.rounds[0].matches[0];
  assert.equal(Bracket.setWinner(tournament, 0, 0, first.teamIds[0]), false);
  assert.equal(Bracket.clearWinner(tournament, 0, 0), false);
});

test('no avanza una ronda con cruces sin decidir', () => {
  const tournament = makeTournament(4);
  tournament.rounds = [Bracket.createInitialRound(tournament.teams.map(team => team.id))];
  assert.equal(Bracket.advanceRound(tournament, 0), null);
});

test('genera final y partido por el bronce tras decidir las semifinales', () => {
  const tournament = makeTournament(4);
  tournament.rounds = [Bracket.createInitialRound(tournament.teams.map(team => team.id))];
  decideRound(tournament, 0);
  Bracket.advanceRound(tournament, 0);
  const final = tournament.rounds.find(round => round.isFinal);
  const bronze = tournament.rounds.find(round => round.isBronze);
  assert.ok(final);
  assert.equal(final.matches.length, 1);
  assert.ok(bronze);
  assert.equal(bronze.matches.length, 1);
  assert.equal(bronze.matches[0].teamIds.length, 2);
});

test('actualiza victorias y puntos sin contar los BYE', () => {
  const tournament = makeTournament(3);
  tournament.rounds = [Bracket.createInitialRound(tournament.teams.map(team => team.id))];
  decideRound(tournament, 0);
  const pending = tournament.rounds[0].matches.find(match => !match.bye);
  const winner = tournament.teams.find(team => team.id === pending.winnerId);
  const loser = tournament.teams.find(team => team.id === pending.teamIds.find(id => id !== pending.winnerId));
  assert.equal(winner.wins, 1);
  assert.equal(winner.points, 3);
  assert.equal(loser.losses, 1);
  for (const team of tournament.teams) {
    if (team.id === winner.id || team.id === loser.id) continue;
    assert.equal(team.wins, 0);
    assert.equal(team.losses, 0);
    assert.equal(team.points, 0);
  }
});

test('completa un torneo de 8 equipos con un único campeón', () => {
  const tournament = makeTournament(8);
  tournament.rounds = [Bracket.createInitialRound(tournament.teams.map(team => team.id))];
  for (let index = 0; index < tournament.rounds.length; index += 1) {
    const round = tournament.rounds[index];
    if (round.isFinal) break;
    if (round.isBronze) continue;
    decideRound(tournament, index);
    assert.ok(Bracket.advanceRound(tournament, index));
  }
  const finalIndex = tournament.rounds.findIndex(round => round.isFinal);
  decideRound(tournament, finalIndex);
  const champion = tournament.teams.find(team => team.id === tournament.rounds[finalIndex].matches[0].winnerId);
  assert.ok(champion);
  assert.equal(champion.wins, 3);
  assert.equal(champion.points, 9);
  const decided = tournament.teams.filter(team => team.wins >= 3);
  assert.equal(decided.length, 1);
});

test('los puntos por victoria y derrota salen de la configuración del torneo', () => {
  const tournament = makeTournament(2);
  tournament.rounds = [Bracket.createInitialRound(tournament.teams.map(team => team.id))];
  tournament.scoring = { win: 5, draw: 2, loss: 1 };
  decideRound(tournament, 0);
  const winner = tournament.teams.find(team => team.wins === 1);
  const loser = tournament.teams.find(team => team.losses === 1);
  assert.equal(winner.points, 5);
  assert.equal(loser.points, 1);
});

test('normalizeScoring usa 3-1-0 por defecto y limita los valores a 0-999', () => {
  assert.deepEqual(Bracket.normalizeScoring(), { win: 3, draw: 1, loss: 0, bronze: false, bestOf: 1 });
  assert.deepEqual(Bracket.normalizeScoring({ win: 12.7, draw: -4, loss: 'x', bronze: true, bestOf: 5 }), { win: 12, draw: 0, loss: 0, bronze: true, bestOf: 5 });
  assert.equal(Bracket.normalizeScoring({ bestOf: 4 }).bestOf, 1);
});

test('el empate reparte los puntos de empate en una liga', () => {
  const tournament = makeTournament(2);
  tournament.format = 'roundrobin';
  Bracket.prepareRounds(tournament);
  assert.equal(Bracket.setScore(tournament, 0, 0, 0, 0), true);
  assert.equal(tournament.rounds[0].matches[0].draw, true);
  assert.equal(tournament.teams[0].points, 1);
  assert.equal(tournament.teams[1].points, 1);
  assert.equal(tournament.teams[0].draws, 1);
  assert.equal(tournament.teams[0].wins, 0);
  assert.equal(Bracket.championOf(tournament), null);
  Bracket.restoreResults(tournament);
  assert.equal(Bracket.matchStatus(tournament, tournament.rounds[0], tournament.rounds[0].matches[0]), 'Finalizado');
  assert.equal(tournament.teams[0].points, 1);
});

test('un 0–0 sin resultado confirmado sigue pendiente al cargar una jornada', () => {
  const tournament = makeTournament(4);
  tournament.format = 'roundrobin';
  Bracket.prepareRounds(tournament);
  const round = tournament.rounds[0];
  const [unconfirmed, inferredByAnOldWorker] = round.matches;
  unconfirmed.scores = [0, 0];
  Object.assign(inferredByAnOldWorker, { scores: [0, 0], draw: true });

  Bracket.restoreResults(tournament);
  for (const match of round.matches) {
    assert.deepEqual(match.scores, [null, null]);
    assert.equal(Bracket.matchStatus(tournament, round, match), 'Pendiente');
    assert.equal(Bracket.matchStarted(match), false);
  }
  assert.ok(tournament.teams.every(team => team.points === 0 && team.draws === 0));
});

test('el sorteo de la siguiente ronda empareja por puntos o al azar según las reglas', t => {
  const tournament = makeTournament(6);
  tournament.rounds = [Bracket.createSeededRound(tournament.teams.map(team => team.id))];
  for (const matchIndex of [2, 3]) {
    assert.ok(Bracket.setScore(tournament, 0, matchIndex, 1, 0));
  }
  const stage = structuredClone(tournament.rounds[0]);
  function drawWith(pairing) {
    const copy = { ...structuredClone(tournament), pairing };
    const next = Bracket.advanceRound(copy, 0);
    assert.deepEqual(copy.rounds[0], stage);
    return next.matches.map(match => match.teamIds);
  }
  assert.deepEqual(drawWith('points'), [['t3', 't5'], ['t1', 't2']]);
  let step = 0;
  t.mock.method(Math, 'random', () => ++step / 100);
  assert.deepEqual(drawWith('random'), [['t2', 't3'], ['t5', 't1']]);
});

test('la eliminación directa rechaza empates y series fuera de rango', () => {
  const tournament = makeTournament(2);
  tournament.rounds = [Bracket.createInitialRound(['a', 'b'])];
  assert.equal(Bracket.setScore(tournament, 0, 0, 1, 1), false);
  tournament.scoring = { bestOf: 3 };
  assert.equal(Bracket.setScore(tournament, 0, 0, 3, 0), false);
  assert.equal(Bracket.setScore(tournament, 0, 0, 2, 1), true);
  assert.ok(tournament.rounds[0].matches[0].winnerId);
});

test('el bronce solo suma puntos cuando la regla lo activa', () => {
  const tournament = makeTournament(2);
  tournament.rounds = [Bracket.createBronzeRound(['t1', 't2'])];
  assert.equal(Bracket.setWinner(tournament, 0, 0, 't1'), true);
  const winner = tournament.teams.find(team => team.id === 't1');
  assert.equal(winner.points, 0);
  tournament.scoring = { bronze: true };
  Bracket.updateRecords(tournament);
  assert.equal(winner.points, 3);
});

test('la liga programa todos los cruces una sola vez', () => {
  const tournament = makeTournament(5);
  tournament.format = 'roundrobin';
  Bracket.prepareRounds(tournament);
  const pairs = [];
  tournament.rounds.forEach(round => round.matches.forEach(match => pairs.push(match.teamIds.slice().sort().join('|'))));
  assert.equal(pairs.length, 10);
  assert.equal(new Set(pairs).size, 10);
  assert.equal(Bracket.advanceRound(tournament, 0), null);
});

test('el suizo genera rondas sin repetir cruces y respeta el límite', () => {
  const tournament = makeTournament(4);
  tournament.format = 'swiss';
  Bracket.prepareRounds(tournament);
  for (let guard = 0; guard < 10; guard += 1) {
    const index = tournament.rounds.length - 1;
    const round = tournament.rounds[index];
    if (!round) break;
    round.matches.forEach((match, matchIndex) => {
      if (!match.winnerId && !match.bye) Bracket.setWinner(tournament, index, matchIndex, match.teamIds[0]);
    });
    if (!Bracket.advanceRound(tournament, index)) break;
  }
  const pairs = [];
  tournament.rounds.forEach(round => round.matches.forEach(match => {
    if (match.teamIds[1]) pairs.push(match.teamIds.slice().sort().join('|'));
  }));
  assert.equal(new Set(pairs).size, pairs.length);
  assert.ok(tournament.rounds.length <= Bracket.swissRoundLimit(tournament));
});

test('la doble eliminación da repesca y corona un único campeón', () => {
  const tournament = makeTournament(8);
  tournament.format = 'double';
  Bracket.prepareRounds(tournament);
  for (let guard = 0; guard < 40; guard += 1) {
    const index = tournament.rounds.length - 1;
    const round = tournament.rounds[index];
    if (!round) break;
    round.matches.forEach((match, matchIndex) => {
      if (!match.winnerId && !match.bye) Bracket.setWinner(tournament, index, matchIndex, match.teamIds[0]);
    });
    if (!Bracket.advanceRound(tournament, index)) break;
  }
  const champion = Bracket.championOf(tournament);
  assert.ok(champion);
  assert.ok(tournament.rounds.some(round => round.bracket === 'losers'));
  assert.equal(tournament.rounds.filter(round => round.bracket === 'final').length, 1);
});

test('los grupos generan playoffs con los dos primeros de cada grupo', () => {
  const tournament = makeTournament(8);
  tournament.format = 'groups';
  Bracket.prepareRounds(tournament);
  assert.equal(tournament.groups.length, 2);
  tournament.rounds.forEach((round, index) => {
    round.matches.forEach((match, matchIndex) => {
      if (!match.winnerId && !match.bye) Bracket.setWinner(tournament, index, matchIndex, match.teamIds[0]);
    });
  });
  const playoffs = Bracket.advanceRound(tournament, tournament.rounds.length - 1);
  assert.ok(playoffs);
  assert.equal(playoffs.phase, 'playoffs');
  assert.equal(playoffs.matches.length, 2);
});

test('resuelve torneo, ronda y cruce y conserva el BO de resultados anteriores', () => {
  const t = makeTournament(4);
  t.scoring = { bestOf: 3 };
  Bracket.prepareRounds(t);
  const round = t.rounds[0];
  const [first, second] = round.matches;
  assert.equal(Bracket.effectiveBestOf(t, round, first), 3);
  assert.ok(Bracket.setRoundBestOf(t, 0, 5));
  assert.ok(Bracket.setMatchBestOf(t, 0, 0, 1));
  assert.equal(Bracket.effectiveBestOf(t, round, first), 1);
  assert.equal(Bracket.effectiveBestOf(t, round, second), 5);
  assert.ok(Bracket.setMatchBestOf(t, 0, 0, ''));
  assert.equal(Bracket.effectiveBestOf(t, round, first), 5);
  assert.ok(Bracket.setScore(t, 0, 0, 2, 1));
  assert.equal(first.winnerId, null);
  assert.equal(Bracket.setMatchBestOf(t, 0, 0, 7), false);
  assert.ok(Bracket.setRoundBestOf(t, 0, ''));
  t.scoring.bestOf = 7;
  assert.equal(Bracket.effectiveBestOf(t, round, first), 5);
  assert.equal(Bracket.effectiveBestOf(t, round, second), 7);
  for (const score of [-1, 0.3, 4, '']) assert.equal(Bracket.setScore(t, 0, 0, score, 0), false);
  assert.ok(Bracket.setScore(t, 0, 0, 3, 2));
  assert.equal(first.winnerId, first.teamIds[0]);
});

test('la repesca de dos equipos exige una segunda derrota al campeón invicto', () => {
  const t = makeTournament(2);
  t.format = 'double';
  Bracket.prepareRounds(t);
  assert.ok(Bracket.setScore(t, 0, 0, 1, 0));
  assert.equal(Bracket.championOf(t), null);
  assert.equal(Bracket.advanceRound(t, 0).bracket, 'losers');
  assert.equal(Bracket.advanceRound(t, 1).bracket, 'final');
  assert.ok(Bracket.setScore(t, 2, 0, 0, 1));
  assert.equal(Bracket.championOf(t), null);
  const reset = Bracket.advanceRound(t, 2);
  assert.equal(reset.bracket, 'reset');
  assert.ok(Bracket.setScore(t, 3, 0, 1, 0));
  assert.equal(Bracket.championOf(t).id, reset.matches[0].teamIds[0]);
});

test('corrige un marcador de una ronda usada para sembrar si conserva el ganador', () => {
  const t = makeTournament(4);
  t.scoring = { bestOf: 5 };
  Bracket.prepareRounds(t);
  for (const index of [0, 1]) assert.ok(Bracket.setScore(t, 0, index, 3, 0));
  assert.ok(Bracket.advanceRound(t, 0));
  assert.ok(Bracket.setScore(t, 0, 0, 3, 2));
  assert.equal(Bracket.setScore(t, 0, 0, 0, 3), false);
  assert.deepEqual(t.rounds[0].matches[0].scores, [3, 2]);
});

test('un participante pendiente no es un BYE ni un resultado válido', () => {
  const match = { teamIds: ['a', null], bye: false, winnerId: 'a', scores: [null, null] };
  assert.equal(Bracket.matchDecided(match, true), false);
  assert.equal(Bracket.matchDecided({ ...match, bye: true }, true), true);
  assert.equal(Bracket.matchDecided({ ...match, teamIds: [null, null], bye: true }, true), false);
});

test('corregir un resultado recalcula la final y el bronce y conserva el historial', () => {
  const t = makeTournament(4);
  Bracket.prepareRounds(t);
  decideRound(t, 0);
  assert.ok(Bracket.advanceRound(t, 0));
  decideRound(t, 1);
  decideRound(t, 2);
  const previous = t.rounds[0].matches[0];
  const winner = previous.teamIds.find(id => id !== previous.winnerId);
  assert.ok(Bracket.correctResult(t, 0, 0, 'winner', winner));
  assert.equal(t.rounds.length, 3);
  assert.ok(t.rounds[1].matches[0].teamIds.includes(winner));
  assert.ok(t.rounds[2].matches[0].teamIds.includes(previous.winnerId));
  assert.equal(Bracket.championOf(t), null);
  assert.equal(t.rounds[0].matches[0].winnerId, winner);
  assert.equal(t.rounds[0].matches[0].resultHistory.length, 1);
  assert.ok(Bracket.correctResult(t, 0, 0, 'clear'));
  assert.equal(t.rounds.length, 1);
  assert.equal(t.rounds[0].matches[0].winnerId, null);
  assert.equal(t.rounds[0].matches[0].resultHistory.length, 2);
});

test('corregir el marcador con el mismo ganador conserva los cruces y resultados posteriores', () => {
  const t = makeTournament(4);
  t.scoring = { bestOf: 3 };
  Bracket.prepareRounds(t);
  decideRound(t, 0);
  Bracket.advanceRound(t, 0);
  decideRound(t, 1);
  const later = structuredClone(t.rounds.slice(1));
  assert.ok(Bracket.correctResult(t, 0, 0, 'score', [2, 1]));
  assert.deepEqual(t.rounds.slice(1), later);
  assert.deepEqual(t.rounds[0].matches[0].resultHistory[0].scores, [2, 0]);
});

test('al cargar se limpian resultados fantasma y sus fases, pero se conserva el BYE legítimo', () => {
  const t = makeTournament(3);
  Bracket.prepareRounds(t);
  decideRound(t, 0);
  Bracket.advanceRound(t, 0);
  const [bye, match] = t.rounds[0].matches;
  match.scores = [null, null];
  Bracket.restoreResults(t);
  assert.equal(t.rounds.length, 1);
  assert.equal(Bracket.matchStatus(t, t.rounds[0], match), 'Pendiente');
  assert.equal(Bracket.matchStatus(t, t.rounds[0], bye), 'Pase directo');
  assert.equal(bye.winnerId, bye.teamIds[0]);
  assert.equal(t.teams.reduce((sum, team) => sum + team.points, 0), 0);
  assert.equal(Bracket.advanceRound(t, 0), null);
});

test('una corrección inválida no descarta rondas posteriores', () => {
  const t = makeTournament(4);
  Bracket.prepareRounds(t);
  decideRound(t, 0);
  Bracket.advanceRound(t, 0);
  const old = JSON.stringify(t);
  assert.equal(Bracket.correctResult(t, 0, 0, 'score', [99, 0]), false);
  assert.equal(JSON.stringify(t), old);
});

test('un ganador fantasma con rival pendiente no permite avanzar', () => {
  const t = makeTournament(4);
  Bracket.prepareRounds(t);
  const match = t.rounds[0].matches[0];
  match.teamIds[1] = null;
  match.bye = false;
  match.winnerId = match.teamIds[0];
  Bracket.setWinner(t, 0, 1, t.rounds[0].matches[1].teamIds[0]);
  assert.equal(Bracket.advanceRound(t, 0), null);
});

test('el cuadro muestra conexiones provisionales hasta la final y usa las reales al sortear', () => {
  const t = makeTournament(8);
  Bracket.prepareRounds(t);
  const original = structuredClone(t.rounds);
  const initial = Bracket.bracketLayout(t);
  assert.deepEqual(initial.rounds.map(round => round.name), ['CUARTOS DE FINAL', 'SEMIFINALES', 'GRAN FINAL']);
  assert.equal(initial.edges.length, 6);
  assert.ok(initial.edges.every(edge => edge.provisional));
  assert.ok(initial.rounds.slice(1).every(round => round.matches.every(match => match.teamIds.every(id => id === null))));
  assert.deepEqual(t.rounds, original);

  decideRound(t, 0);
  const semifinals = Bracket.advanceRound(t, 0);
  const current = Bracket.bracketLayout(t);
  assert.equal(current.edges.filter(edge => edge.provisional).length, 2);
  assert.deepEqual(new Set(current.edges.filter(edge => !edge.provisional).map(edge => edge.to)),
    new Set(semifinals.matches.map(match => match.id)));
});

test('la actividad de un cruce incluye marcadores parciales e historial, con los pases directos aparte', () => {
  const t = makeTournament(3);
  Bracket.prepareRounds(t);
  t.startedAt = '2026-12-10T12:00:00Z';
  t.trackingEnabled = true;
  assert.equal(Bracket.hasMatchActivity(t), false);
  const matchIndex = t.rounds[0].matches.findIndex(match => !match.bye);
  t.scoring = { bestOf: 3 };
  assert.ok(Bracket.setScore(t, 0, matchIndex, 1, 0));
  assert.equal(Bracket.hasMatchActivity(t), true);
  assert.ok(Bracket.correctResult(t, 0, matchIndex, 'clear'));
  assert.equal(Bracket.hasMatchActivity(t), true);
});

test('suizo distribuye los descansos y las cabezas de serie reciben los BYE disponibles', () => {
  const t = makeTournament(7);
  t.format = 'swiss';
  Bracket.prepareRounds(t);
  const byes = [];
  for (let i=0;i<3;i++) {
    const round = t.rounds[i];
    byes.push(round.matches.find(m=>m.bye).teamIds[0]);
    round.matches.forEach((m,j)=>{if(!m.bye) Bracket.setWinner(t,i,j,m.teamIds[0]);});
    Bracket.advanceRound(t,i);
  }
  assert.equal(new Set(byes).size,3);
  t.format = 'knockout'; t.rules = { seeds:t.teams.map(team=>team.id) }; Bracket.prepareRounds(t);
  assert.equal(t.rounds[0].matches.find(m=>m.bye).teamIds[0],t.teams[0].id);
});

test('Elo se reconstruye desde resultados confirmados y se mantiene al repetir la consulta', () => {
  const t = makeTournament(2); t.rules = { elo:true, initial:1500, k:32 };
  Bracket.prepareRounds(t);
  const match = t.rounds[0].matches[0];
  const analyze = () => require('./competition-rules').analyze(t,m=>Bracket.matchDecided(m,true));
  assert.equal(analyze().get(match.teamIds[0]).history.length,0);
  Bracket.setWinner(t,0,0,match.teamIds[0]);
  assert.equal(analyze().get(match.teamIds[0]).elo,1516);
  assert.equal(analyze().get(match.teamIds[1]).elo,1484);
  assert.equal(analyze().get(match.teamIds[0]).history.length,1);
});

test('Free For All conserva empates, cruces multiequipo y recalcula tras una corrección', () => {
  const t = makeTournament(8); t.format='ffa'; t.ffa={ size:4, rounds:2, qualify:2, points:[8,5,3,1] };
  Bracket.prepareRounds(t);
  const ffa=require('./free-for-all');
  assert.ok(t.rounds[0].matches.every(m=>m.teamIds.length===4));
  assert.equal(ffa.setPlaces(t,0,0,[1,1,2,4]),false);
  assert.equal(ffa.setPlaces(t,0,0,[1,1,3,4]),true);
  ffa.setPlaces(t,0,1,[1,2,3,4]); ffa.advance(t);
  assert.equal(t.rounds[1].matches[0].teamIds.length,4);
  ffa.setPlaces(t,0,0,[1,2,4,3]); assert.equal(t.rounds.length,2);
  ffa.setPlaces(t,0,0,[3,2,1,4]); assert.equal(t.rounds.length,1);
});

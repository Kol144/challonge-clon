'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('./brawl-stars');
require('./tournament-bracket');
require('./tournament-data');
require('./tournament-library');

test('la copia versionada conserva los resultados y excluye credenciales y metadatos de sala', () => {
  const state = { name:'Copa', id:'cup', teams:[{ id:'a', name:'Ana' },{ id:'b', name:'Bea' }], rounds:[] };
  TournamentBracket.prepareRounds(state);
  TournamentBracket.setScore(state,0,0,1,0);
  const saved = TournamentLibrary.encode({ ...state, token:'privado', recoveryHash:'privado', referees:[] });
  assert.doesNotMatch(saved,/privado|recoveryHash|referees/);
  const tournament = TournamentLibrary.decode(saved);
  assert.deepEqual(tournament.rounds[0].matches[0].scores,[1,0]);
  assert.throws(() => TournamentLibrary.decode('{'));
  const envelope = JSON.parse(saved);
  envelope.tournament.teams.push(envelope.tournament.teams[0]);
  assert.throws(() => TournamentLibrary.decode(JSON.stringify(envelope)));
  envelope.version = 2;
  assert.throws(() => TournamentLibrary.decode(JSON.stringify(envelope)),/Versión/);
});

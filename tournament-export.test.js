'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const bracket = require('./tournament-bracket');

const context = { TournamentBracket: bracket };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync('tournament-export.js', 'utf8'), context);
const exporter = context.TournamentExport;

test('exporta rondas y marcadores y protege CSV frente a fórmulas', () => {
  const tournament = {
    name: 'Copa <1>',
    teams: [{ id: 'a', name: '=EQUIPO', wins: 1, points: 3 }, { id: 'b', name: 'Beta', losses: 1, points: 0 }],
    rounds: [{ name: 'Final', matches: [{ teamIds: ['a', 'b'], scores: [2, 1], winnerId: 'a' }] }]
  };
  const svg = exporter.bracketSvg(tournament);
  assert.match(svg, /Copa &lt;1&gt;/);
  assert.match(svg, /=EQUIPO/);
  assert.match(svg, />2<\/text>/);
  assert.match(exporter.resultsCsv(tournament), /"'=EQUIPO"/);
  assert.match(exporter.standingsCsv(tournament), /"'=EQUIPO"/);
  assert.equal(exporter.standings(tournament)[0].gamesFor, 2);
});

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

test('la liga comparte posiciones y conserva diferencias negativas como números en CSV', () => {
  const tournament = {
    name: 'Liga',
    format: 'roundrobin',
    teams: ['a', 'b', 'c'].map(id => ({ id, name: id })),
    rounds: []
  };
  bracket.prepareRounds(tournament);
  assert.equal(exporter.standings(tournament).map(team => team.position).join(','), '1,1,1');
  bracket.setScore(tournament, 0, 0, 1, 0);
  assert.match(exporter.standingsCsv(tournament), /,"-1","0",/);
  assert.match(exporter.standingsSvg(tournament), /Disputados.*Partidas ganadas.*Estado/s);
  assert.equal(bracket.connections(tournament).length, 0);
});

test('un pase directo y los cruces pendientes tienen cero partidos disputados', () => {
  const tournament = {
    name: 'Copa nueva', format: 'knockout',
    teams: ['a', 'b', 'c'].map(id => ({ id, name: id })),
    rounds: []
  };
  bracket.prepareRounds(tournament);
  assert.ok(exporter.standings(tournament).every(team => team.played === 0 && team.won === 0 && team.status === 'Pendiente'));
  const bye = exporter.resultsCsv(tournament).split('\r\n').find(row => row.includes('Pase directo'));
  assert.match(bye, /,"","","","","","Pase directo"$/);
});

test('la final y el bronce determinan la posición y se conectan con las semifinales', () => {
  const tournament = {
    name: 'Eliminación', format: 'knockout',
    scoring: { win: 0, draw: 0, loss: 10, bronze: false },
    teams: ['a', 'b', 'c', 'd'].map(id => ({ id, name: id }))
  };
  bracket.prepareRounds(tournament);
  bracket.setScore(tournament, 0, 0, 1, 0);
  bracket.setScore(tournament, 0, 1, 1, 0);
  bracket.advanceRound(tournament, 0);
  bracket.setScore(tournament, 1, 0, 1, 0);
  bracket.setScore(tournament, 2, 0, 1, 0);
  const rows = exporter.standings(tournament);
  assert.equal(rows.map(team => team.status).join(','), 'Campeón,Subcampeón,Tercer puesto,Eliminado');
  assert.equal(rows[2].won, 1);
  assert.equal(bracket.connections(tournament).filter(edge => !edge.passed).length, 2);
  assert.equal(exporter.bracketSvg(tournament).match(/class="connection"/g).length, 4);
});

test('el SVG conserva los cruces pendientes de sorteo y sus líneas discontinuas', () => {
  const tournament = {
    name: 'Copa pendiente', format: 'knockout',
    teams: ['a', 'b', 'c', 'd'].map(id => ({ id, name: id }))
  };
  bracket.prepareRounds(tournament);
  const svg = exporter.bracketSvg(tournament);
  assert.match(svg, /GRAN FINAL/);
  assert.match(svg, /Por sortear/);
  assert.equal(svg.match(/stroke-dasharray="6 4"/g).length, 2);
  assert.equal(tournament.rounds.length, 1);
});

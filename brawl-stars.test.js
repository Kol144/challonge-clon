'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanTag, normalizeBattleLog } = require('./brawl-stars');

test('normaliza tags con y sin almohadilla y rechaza tags inválidos', () => {
  assert.equal(cleanTag('#2R20PL0UR'), '2R20PL0UR');
  assert.equal(cleanTag('2R20PL0UR'), '2R20PL0UR');
  assert.throws(() => cleanTag('tag inválido'));
});

test('normaliza participantes en equipos y asocia el estelar por tag', () => {
  const result = normalizeBattleLog({ items: [{
    battleTime: '20261027T120000.000Z', event: { mode: 'gemGrab', map: 'Mapa' },
    battle: { result: 'victory', starPlayer: { tag: '#2R20PL0UR', name: 'Sergio' }, teams: [[
      { tag: '#2R20PL0UR', name: 'Sergio', brawler: { name: 'Shelly' } },
      { tag: '#8U2Q9Y0', name: 'Otra persona' }
    ], [{ name: 'Sin tag', brawler: {} }]] }
  }] });
  assert.equal(result[0].participants.length, 3);
  assert.equal(result[0].participants[0].isStarPlayer, true);
  assert.equal(result[0].participants[1].isStarPlayer, false);
  assert.equal(result[0].participants[0].brawler, 'Shelly');
  assert.equal(result[0].participants[1].brawler, null);
  assert.equal(result[0].starPlayer.tag, '#2R20PL0UR');
  assert.equal(result[0].mode, 'gemGrab');
  assert.equal(result[0].dataAvailable.map, true);
});

test('maneja historial alternativo, campos incompletos y ausencia del estelar', () => {
  const result = normalizeBattleLog({ items: [{ battle: { players: [{ name: 'Jugador', brawler: { name: 'Nita' } }] } }] });
  assert.equal(result[0].participants[0].name, 'Jugador');
  assert.equal(result[0].participants[0].isStarPlayer, false);
  assert.equal(result[0].starPlayer.available, false);
  assert.equal(result[0].map, null);
  assert.equal(result[0].dataAvailable.battleTime, false);
});

test('usa el nombre del estelar solo cuando identifica a un único participante', () => {
  const unique = normalizeBattleLog({items:[{battle:{starPlayer:{name:'Único'},teams:[[{name:'Único',tag:'#2R20PL0UR'}]]}}]});
  assert.equal(unique[0].participants[0].isStarPlayer,true);
  const ambiguous = normalizeBattleLog({items:[{battle:{starPlayer:{name:'Duplicado'},teams:[[{name:'Duplicado',tag:'#2R20PL0UR'},{name:'Duplicado',tag:'#8U2Q9Y0'}]]}}]});
  assert.equal(ambiguous[0].participants.every(player=>!player.isStarPlayer),true);
});


test('calcula victorias desde resultados conocidos y separa una alineación completa', () => {
  const { summarizeBattles } = require('./brawl-stars');
  const games = [
    { battleTime: '20250712T074400.000Z', teams: [[{ tag: '#P2', brawler: 'Colt' }, { tag: '#P8' }], [{ tag: '#Q2' }]], playerTag: '#P2', result: 'victory', map: 'Mapa' },
    { battleTime: '20250712T074500.000Z', participants: [{ tag: '#P2', brawler: 'Colt' }], playerTag: '#P2' }
  ];
  const player = summarizeBattles(games, ['#P2']);
  assert.equal(player.wins, 1);
  assert.equal(player.unknown, 1);
  assert.deepEqual(player.brawlers.get('Colt'), { picks: 2, known: 1, wins: 1 });
  assert.equal(summarizeBattles(games, ['#P2', '#P8'], true).games, 1);
});

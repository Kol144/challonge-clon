'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('./tournament-bracket');
const simulation = require('./tournament-simulation');

for (const format of Object.keys(engine.FORMATS)) {
  test(`la simulación completa ${format} con participantes impares`, () => {
    for (const count of [3, 5, 9]) {
      const t = simulation.create(count, format, 5);
      simulation.play(t, 'tournament');
      if (format === 'knockout' || format === 'double' || (format === 'groups' && count >= 4)) {
        assert.ok(engine.championOf(t), format + ' · ' + count);
      }
      assert.ok(t.rounds.flatMap(round => round.matches).every(match => engine.matchDecided(match, true)));
      assert.ok(t.rounds.flatMap(round => round.matches).filter(match => !match.bye)
        .every(match => format === 'ffa' ? require('./free-for-all').validPlaces(match.places,match.teamIds.length) :
          match.scores.every(value => Number.isInteger(value) && value <= 3)));
      assert.equal(t.trackingEnabled, undefined);
    }
  });
}

test('la simulación respeta BYE, etapas, empates y el formato de cada cruce', () => {
  const knockout = simulation.create(5, 'knockout', 3);
  assert.equal(knockout.rounds[0].matches.filter(match => match.bye).length, 3);
  const { roundIndex, matchIndex } = simulation.nextMatch(knockout);
  assert.ok(engine.setMatchBestOf(knockout, roundIndex, matchIndex, 7));
  assert.ok(simulation.playMatch(knockout, roundIndex, matchIndex, () => 0.4));
  assert.ok(knockout.rounds[roundIndex].matches[matchIndex].scores.includes(4));
  const league = simulation.create(4, 'roundrobin', 5);
  assert.ok(simulation.playMatch(league, 0, 0, () => 0.1));
  assert.equal(league.rounds[0].matches[0].draw, true);
  simulation.play(league, 'round');
  assert.equal(league.rounds[1].matches.some(match => match.winnerId || match.draw), false);
  assert.throws(() => simulation.create(0, 'swiss', 3), RangeError);
});

test('simular y restablecer una copia no cambia el torneo oficial', () => {
  const source = simulation.create(4, 'knockout', 5);
  source.trackingEnabled = true;
  source.apiBattles = [{ battleTime: '20260101T120000.000Z' }];
  source.teams[0].playerTags = ['#ABC'];
  engine.setMatchBestOf(source, 0, 0, 7);
  const before = structuredClone(source);
  const seed = simulation.copy(source);
  const copy = structuredClone(seed);
  simulation.play(copy, 'tournament');
  assert.ok(engine.championOf(copy));
  assert.deepEqual(source, before);
  assert.deepEqual(seed.apiBattles, []);
  assert.deepEqual(seed.teams[0].playerTags, []);
  assert.equal(seed.rounds[0].matches[0].bestOf, 7);
  assert.equal(seed.rounds[0].matches[0].winnerId, null);
});

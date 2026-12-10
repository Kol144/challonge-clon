(() => {
  'use strict';
  const criteria = Object.freeze({ wins:'Victorias', difference:'Diferencia de partidas', direct:'Enfrentamiento directo',
    buchholz:'Buchholz', median:'Median-Buchholz', sonneborn:'Sonneborn-Berger', manual:'Orden manual' });
  function bounded(value, fallback, min, max) {
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  }
  function rules(input = {}) {
    input = input || {};
    return {
      groupCount: [2,4,8].includes(input.groupCount) ? input.groupCount : 2,
      qualifiers: input.qualifiers === 1 ? 1 : 2, resetFinal: input.resetFinal !== false,
      tie: Array.isArray(input.tie) ? [...new Set(input.tie.filter(key => Object.hasOwn(criteria,key)))] : [],
      seeds: Array.isArray(input.seeds) ? [...new Set(input.seeds.filter(id => typeof id === 'string').slice(0,512))] : [],
      elo: input.elo === true, initial: bounded(input.initial,1500,100,4000), k: bounded(input.k,32,1,128)
    };
  }
  function analyze(tournament, decided) {
    const config = rules(tournament.rules);
    const stats = new Map(tournament.teams.map(team => [team.id, { id:team.id, points:team.points || 0,
      wins:team.wins || 0, opponents:[], difference:0, direct:0, buchholz:0, median:0, sonneborn:0,
      manual:0, elo:config.initial, history:[] }]));
    config.seeds.forEach((id,index) => { if (stats.has(id)) stats.get(id).manual = config.seeds.length - index; });
    for (const round of tournament.rounds || []) for (const match of round.matches) {
      if (match.bye || !decided(match)) continue;
      const [a,b] = match.teamIds.map(id => stats.get(id));
      if (!a || !b) continue;
      const score = match.draw ? 0.5 : Number(match.winnerId === a.id);
      if (config.elo) {
        const delta = Math.round(config.k * (score - 1 / (1 + 10 ** ((b.elo-a.elo)/400))));
        a.elo += delta; b.elo -= delta;
        a.history.push({ match:match.id, delta, rating:a.elo }); b.history.push({ match:match.id, delta:-delta, rating:b.elo });
      }
      if (match.isBronze && !tournament.scoring?.bronze) continue;
      const diff = match.scores[0]-match.scores[1];
      a.difference += diff; b.difference -= diff;
      a.opponents.push(b.points); b.opponents.push(a.points);
      a.sonneborn += score*b.points; b.sonneborn += (1-score)*a.points;
      if (a.points === b.points) { a.direct += score; b.direct += 1-score; }
    }
    for (const team of stats.values()) {
      team.buchholz = team.opponents.reduce((a,b) => a+b,0);
      team.median = team.opponents.length > 2 ? team.buchholz - Math.max(...team.opponents) - Math.min(...team.opponents) : 0;
    }
    return stats;
  }
  const api = { rules, criteria, analyze };
  if (typeof module === 'object' && module.exports) module.exports = api;
  globalThis.CompetitionRules = api;
})();

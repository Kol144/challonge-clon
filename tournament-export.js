(function (root) {
  'use strict';
  const engine = typeof module === 'object' ? require('./tournament-bracket') : root.TournamentBracket;

  function xml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
  }

  function csvRow(values) {
    return values.map(value => {
      let text = String(value ?? '');
      if (typeof value === 'string' && /^(?:[\t\r\n]|\s*[=+@-])/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    }).join(',');
  }

  function svgDocument(width, height, title, content) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>${xml(title)}</title><rect width="100%" height="100%" fill="#111110"/><g font-family="Arial,sans-serif">${content}</g></svg>`;
  }

  function nameWidth(names) {
    return Math.max(275, ...names.map(name => [...name].length * 18 + 34));
  }

  function bracketSvg(tournament) {
    if (tournament.format === 'ffa') {
      const names = new Map(tournament.teams.map(team=>[team.id,team.name]));
      const lines = tournament.rounds.flatMap(round=>[round.name,...round.matches.flatMap((m,j)=>['Enfrentamiento '+(j+1), ...m.teamIds.map((id,i)=>(m.places?.[i] || '—') + ' · '+names.get(id))])]);
      return svgDocument(1000,90+lines.length*28,tournament.name,lines.map((line,i)=>'<text fill="white" x="30" y="'+(45+i*28)+'">'+xml(line)+'</text>').join(''));
    }
    const { rounds, edges } = engine.bracketLayout(tournament);
    const teams = new Map(tournament.teams.map(team => [team.id, team.name]));
    const cardWidth = nameWidth([...teams.values()]) + 45;
    const columnWidth = cardWidth + 54;
    const width = Math.max(540, 80 + [...tournament.name].length * 25, 80 + rounds.length * columnWidth - 54);
    const height = Math.max(260, ...rounds.map(round => round.matches.length * 140 + 180));
    const positions = new Map();
    const headings = [], cards = [];
    for (const [roundIndex, round] of rounds.entries()) {
      const x = 40 + roundIndex * columnWidth;
      headings.push(`<text x="${x}" y="83" fill="#d7ff3f" font-size="18" font-weight="bold">${xml(round.name)}</text>`);
      for (const [index, match] of round.matches.entries()) {
        const y = 110 + (height - 180) * (index + 0.5) / round.matches.length - 58;
        positions.set(match.id, { x, y });
        const rows = match.teamIds.map((id, side) => {
          const name = teams.get(id) || (side === 1 && match.bye ? 'Pasa directamente' : 'Por decidir');
          const color = !match.bye && id && id === match.winnerId ? '#d7ff3f' : '#f4f0e8';
          const baseline = y + 51 + side * 40;
          return `<text x="${x + 14}" y="${baseline}" fill="${color}" font-size="17">${xml(name)}</text><text x="${x + cardWidth - 15}" y="${baseline}" fill="${color}" text-anchor="end" font-size="18">${xml(match.scores?.[side])}</text>`;
        });
        const status = round.preview ? 'Por sortear' : match.draw ? 'Empate' : engine.matchStatus(tournament, round, match);
        const series = match.bye || round.preview ? '' : ' · BO' + engine.effectiveBestOf(tournament, round, match);
        cards.push(`<rect x="${x}" y="${y}" width="${cardWidth}" height="116" rx="8" fill="#22221f" stroke="#65685a"/><text x="${x + 14}" y="${y + 22}" fill="#bcbcaf" font-size="13">${xml(status + series)}</text><path d="M${x} ${y + 66} h${cardWidth}" stroke="#41433a"/>${rows.join('')}`);
      }
    }
    let lane = 0;
    const lines = edges.map(edge => {
      const a = positions.get(edge.from), b = positions.get(edge.to);
      const detour = edge.span > 1 ? height - 19 - (lane++ % 8) * 5 : undefined;
      const path = engine.connectionPath(a.x + cardWidth, a.y + 58, b.x, b.y + 58, detour);
      return `<path class="connection" d="${path}" fill="none" stroke="#a8bd45" stroke-width="2"${edge.passed && !edge.provisional ? '' : ' stroke-dasharray="6 4"'}/>`;
    });
    return svgDocument(width, height, tournament.name,
      `<text x="40" y="46" fill="#fff" font-size="25" font-weight="bold">${xml(tournament.name)}</text>${headings.join('')}${lines.join('')}${cards.join('')}`);
  }

  function standings(tournament) {
    if (tournament.format === 'ffa') return globalThis.FreeForAll.standings(tournament);
    const format = engine.normalizeFormat(tournament.format);
    const champion = engine.championOf(tournament);
    const stats = new Map(engine.rankTeams(tournament).map(team => [team.id, {
      ...team, played: 0, gamesFor: 0, gamesAgainst: 0, won: 0, lost: 0, tied: 0,
      stage: 0, lastLoss: -1, place: 0, status: 'Pendiente'
    }]));
    const rounds = tournament.rounds || [];
    const started = Boolean(tournament.startedAt) || rounds.some(round => round.matches.some(engine.matchStarted));
    const playoffs = format === 'groups' && rounds.some(round => round.phase === 'playoffs');
    const elimination = format === 'knockout' || format === 'double' || playoffs;
    const finished = rounds.length && (format !== 'swiss' || rounds.length >= engine.swissRoundLimit(tournament)) &&
      rounds.every(round => round.matches.every(match => engine.matchDecided(match, engine.allowsDraw(tournament, round))));
    const bronze = rounds.find(round => round.isBronze);
    const bronzeWinner = bronze?.matches[0]?.winnerId;
    for (const [index, round] of rounds.entries()) for (const match of round.matches) {
      const [first, second] = match.teamIds.map(id => stats.get(id));
      if (!round.isBronze && (format !== 'groups' || round.phase === 'playoffs')) {
        for (const team of [first, second].filter(Boolean)) team.stage = index + 1;
      }
      if (!first || !second || !engine.matchDecided(match, engine.allowsDraw(tournament, round))) continue;
      first.played++; second.played++;
      const [a, b] = match.scores || [];
      if (Number.isInteger(a) && Number.isInteger(b)) {
        first.gamesFor += a; first.gamesAgainst += b;
        second.gamesFor += b; second.gamesAgainst += a;
      }
      if (match.draw) {
        first.tied++; second.tied++;
        continue;
      }
      const winner = match.winnerId === first.id ? first : second;
      const loser = winner === first ? second : first;
      winner.won++; loser.lost++;
      if (round.isBronze) {
        winner.place = 3;
        loser.place = 4;
      } else {
        loser.lastLoss = index + 1;
        if (round.isFinal && winner.id === champion?.id) loser.place = 2;
      }
    }
    for (const team of stats.values()) {
      if (team.id === champion?.id) {
        team.place = 1;
        team.status = 'Campeón';
      } else if (team.place === 2) team.status = 'Subcampeón';
      else if (team.place === 3 && team.id === bronzeWinner) team.status = 'Tercer puesto';
      else if (playoffs && !team.stage) team.status = 'No clasificado';
      else if (elimination && (format === 'double' ? team.lost >= 2 : team.stage > 0 && team.lastLoss === team.stage)) {
        team.status = bronze?.matches.some(match => match.teamIds.includes(team.id) && !match.winnerId)
          ? 'Disputa el bronce' : 'Eliminado';
      } else if (!elimination && finished) team.status = 'Finalizado';
      else if (started && (team.played || team.stage)) team.status = 'En competición';
    }
    const sportingOrder = engine.rankingComparator(tournament);
    function compare(a, b) {
      if (elimination) {
        const place = (a.place || Infinity) - (b.place || Infinity);
        const stage = b.stage - a.stage;
        if (place || stage) return place || stage;
        if (a.stage && a.status === 'Eliminado' && b.status === 'Eliminado') return 0;
      }
      return sportingOrder(a, b);
    }
    const rows = [...stats.values()].sort((a, b) => compare(a, b) || a.name.localeCompare(b.name, 'es'));
    let previous;
    return rows.map((team, index) => {
      team.position = previous && compare(previous, team) === 0 ? previous.position : index + 1;
      previous = team;
      return team;
    });
  }

  function resultsCsv(tournament) {
    const teams = new Map(tournament.teams.map(team => [team.id, team.name]));
    if (tournament.format === 'ffa') {
      const rows = [['Ronda','Enfrentamiento','Equipo','Posición']];
      for (const round of tournament.rounds) for (const [j,m] of round.matches.entries()) {
        m.teamIds.forEach((id,i)=>rows.push([round.name,j+1,teams.get(id),m.places?.[i]]));
      }
      return '\uFEFF'+rows.map(csvRow).join('\r\n');
    }
    const rows = [['Ronda', 'Equipo 1', 'Equipo 2', 'Serie', 'Marcador 1', 'Marcador 2', 'Ganador', 'Estado']];
    for (const round of tournament.rounds || []) for (const match of round.matches || []) {
      rows.push([round.name, teams.get(match.teamIds[0]), teams.get(match.teamIds[1]),
        match.bye ? '' : 'BO' + engine.effectiveBestOf(tournament, round, match), match.scores?.[0], match.scores?.[1],
        match.bye ? '' : teams.get(match.winnerId), match.draw ? 'Empate' : engine.matchStatus(tournament, round, match)]);
    }
    return '\ufeff' + rows.map(csvRow).join('\r\n');
  }

  const standingsColumns = ['Posición', 'Equipo', 'Disputados', 'Victorias', 'Empates', 'Derrotas',
    'Partidas ganadas', 'Partidas perdidas', 'Diferencia', 'Puntos', 'Estado'];

  function standingsValues(team) {
    return [team.position, team.name, team.played, team.won, team.tied, team.lost,
      team.gamesFor, team.gamesAgainst, team.gamesFor - team.gamesAgainst, team.points || 0, team.status];
  }

  function standingsCsv(tournament) {
    return '\ufeff' + [standingsColumns, ...standings(tournament).map(standingsValues)].map(csvRow).join('\r\n');
  }

  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function png(name, svg) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(2, 32767 / image.width, 32767 / image.height,
        Math.sqrt(90000000 / (image.width * image.height)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(image.width * scale));
      canvas.height = Math.max(1, Math.floor(image.height * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('No se pudo generar el PNG');
      download(name, blob, 'image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function standingsSvg(tournament) {
    const rows = standings(tournament);
    const widths = [80, nameWidth(rows.map(team => team.name)), 90, 80, 85, 80, 130, 130, 90, 70, 165];
    const x = widths.map((_, index) => 32 + widths.slice(0, index).reduce((sum, width) => sum + width, 0));
    const width = widths.reduce((sum, column) => sum + column, 64);
    const height = 114 + rows.length * 37;
    const line = (values, y, color) => values.map((value, index) =>
      `<text x="${x[index]}" y="${y}" fill="${color}" font-size="15">${xml(value)}</text>`).join('');
    const content = rows.map((team, index) => {
      const y = 97 + index * 37;
      return `<rect x="20" y="${y}" width="${width - 40}" height="34" rx="4" fill="${index % 2 ? '#20201e' : '#272724'}"/>${line(standingsValues(team), y + 23, '#f4f0e8')}`;
    }).join('');
    const title = tournament.name + ' · Clasificación';
    return svgDocument(width, height, title,
      `<text x="32" y="43" fill="#fff" font-size="24" font-weight="bold">${xml(title)}</text>${line(standingsColumns, 82, '#d7ff3f')}${content}`);
  }

  const exporter = { bracketSvg, standings, standingsCsv, resultsCsv, download, png, standingsSvg };
  if (typeof module === 'object') module.exports = exporter;
  else root.TournamentExport = exporter;
})(globalThis);

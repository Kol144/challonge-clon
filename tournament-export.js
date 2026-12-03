(function (root) {
  'use strict';
  function xml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
  }
  function csvRow(values) {
    return values.map(value => {
      let text = String(value ?? '');
      if (/^[\s]*[=+@\-\t\r]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    }).join(',');
  }
  function bracketSvg(tournament) {
    const rounds = tournament.rounds || [];
    const width = Math.max(360, rounds.length * 320 + 80);
    const height = Math.max(240, ...rounds.map(round => round.matches.length * 138 + 130));
    const teams = new Map(tournament.teams.map(team => [team.id, team.name]));
    const lines = [], cards = [];
    const positions = rounds.map((round, roundIndex) => round.matches.map((match, index) => {
      const x = 40 + roundIndex * 320;
      const y = 95 + (height - 150) * (index + 0.5) / Math.max(round.matches.length, 1) - 48;
      return { x, y, match };
    }));
    positions.forEach((column, index) => column.forEach(({ x, y, match }) => {
      const next = positions[index + 1] || [];
      const target = next.find(item => match.winnerId && item.match.teamIds.includes(match.winnerId));
      if (target) {
        const endX = target.x, endY = target.y + 48, mid = x + 290;
        lines.push(`<path d="M${x + 270} ${y + 48} H${mid} V${endY} H${endX}" fill="none" stroke="#a8bd45" stroke-width="2"/>`);
      }
      const scores = match.scores || [];
      const row = (teamId, number) => {
        const name = teams.get(teamId) || (number === 1 && match.bye ? 'Pasa directamente' : 'Por decidir');
        const color = match.winnerId && teamId === match.winnerId ? '#d7ff3f' : '#f4f0e8';
        return `<text x="${x+12}" y="${y+31+number*38}" fill="${color}" font-size="16">${xml(name.slice(0, 27))}</text><text x="${x+250}" y="${y+31+number*38}" fill="${color}" text-anchor="end" font-size="18">${xml(scores[number] ?? '')}</text>`;
      };
      cards.push(`<rect x="${x}" y="${y}" width="270" height="96" rx="8" fill="#22221f" stroke="#65685a"/><path d="M${x} ${y+48} h270" stroke="#41433a"/>${row(match.teamIds[0],0)}${row(match.teamIds[1],1)}`);
    }));
    const headings = rounds.map((round, index) => `<text x="${40+index*320}" y="66" fill="#d7ff3f" font-size="18" font-weight="bold">${xml(round.name)}</text>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#111110"/><g font-family="Arial,sans-serif"><text x="40" y="30" fill="#fff" font-size="20" font-weight="bold">${xml(tournament.name)}</text>${headings}${lines.join('')}${cards.join('')}</g></svg>`;
  }
  function standings(tournament) {
    const stats = new Map(tournament.teams.map(team => [team.id, { ...team, played: 0, gamesFor: 0, gamesAgainst: 0 }]));
    for (const round of tournament.rounds || []) for (const match of round.matches || []) {
      if (match.bye || (!match.winnerId && !match.draw)) continue;
      const first = stats.get(match.teamIds[0]), second = stats.get(match.teamIds[1]);
      if (!first || !second) continue;
      first.played++; second.played++;
      const [a, b] = match.scores || [];
      if (Number.isInteger(a) && Number.isInteger(b)) {
        first.gamesFor += a; first.gamesAgainst += b;
        second.gamesFor += b; second.gamesAgainst += a;
      }
    }
    const rows = root.TournamentBracket.rankTeams(tournament).map(team => stats.get(team.id));
    let previous;
    return rows.map((team, index) => {
      const key = [team.points || 0, team.wins || 0, team.draws || 0, team.losses || 0].join(':');
      const position = previous?.key === key ? previous.position : index + 1;
      previous = { key, position };
      return { ...team, position };
    });
  }
  function resultsCsv(tournament) {
    const teams = new Map(tournament.teams.map(team => [team.id, team.name]));
    const rows = [['Ronda', 'Equipo 1', 'Equipo 2', 'Marcador 1', 'Marcador 2', 'Ganador']];
    for (const round of tournament.rounds || []) for (const match of round.matches || []) {
      rows.push([round.name, teams.get(match.teamIds[0]), teams.get(match.teamIds[1]),
        match.scores?.[0], match.scores?.[1], teams.get(match.winnerId)]);
    }
    return '\ufeff' + rows.map(csvRow).join('\r\n');
  }
  function standingsCsv(tournament) {
    const rows = [['Posición', 'Equipo', 'Disputados', 'Victorias', 'Derrotas', 'Partidas ganadas', 'Partidas perdidas', 'Diferencia', 'Puntos']];
    for (const team of standings(tournament)) rows.push([team.position, team.name, team.played, team.wins || 0,
      team.losses || 0, team.gamesFor, team.gamesAgainst, team.gamesFor - team.gamesAgainst, team.points || 0]);
    return '\ufeff' + rows.map(csvRow).join('\r\n');
  }
  function download(name, data, type) {
    const blob = new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function png(name, svg) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.width * 2; canvas.height = image.height * 2;
      if (canvas.width * canvas.height > 100000000) { URL.revokeObjectURL(url); alert('El torneo es demasiado grande para exportar como PNG.'); return; }
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => { if (blob) download(name, blob, 'image/png'); URL.revokeObjectURL(url); });
    };
    image.onerror = () => { URL.revokeObjectURL(url); alert('No se pudo generar la imagen.'); };
    image.src = url;
  }
  function standingsSvg(tournament) {
    const rows = standings(tournament);
    const height = 100 + rows.length * 34;
    const items = rows.map((team, index) => `<text x="30" y="${90+index*34}" fill="#f4f0e8" font-size="16">${team.position}. ${xml(team.name)}</text><text x="740" y="${90+index*34}" text-anchor="end" fill="#d7ff3f" font-size="16">${team.points || 0} pts · ${team.wins || 0} V · ${team.losses || 0} D</text>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="${height}"><rect width="100%" height="100%" fill="#111110"/><g font-family="Arial,sans-serif"><text x="30" y="40" fill="#fff" font-size="22">${xml(tournament.name)} · Clasificación</text>${items}</g></svg>`;
  }
  root.TournamentExport = { bracketSvg, standings, standingsCsv, resultsCsv, download, png, standingsSvg };
})(globalThis);

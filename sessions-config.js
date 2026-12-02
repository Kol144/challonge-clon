// GitHub Pages uses the public Worker. The standalone Node site uses its own API.
globalThis.BracketSessionsConfig = Object.freeze({
  url: globalThis.location?.hostname === 'kol144.github.io'
    ? 'https://challonge-clon.sergiocsanchez999.workers.dev/api/sessions/'
    : ''
});

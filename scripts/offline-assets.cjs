// Run after changing a public asset. A regression test checks the committed manifest.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const html = fs.readFileSync('index.html', 'utf8');
const files = [
  'index.html', ...Array.from(html.matchAll(/(?:src|href)="\.\/([^"#?]+)"/g), match => match[1]),
  'assets/icon-512.png', 'assets/vendor/qrcode-2.0.4.js', 'assets/vendor/xlsx-0.20.3.min.js',
  'assets/brawlers.json', 'assets/Bangers.ttf', 'assets/spray-letters.otf', 'assets/corona-estelar.png',
  'assets/bracket-gold-texture.png', 'assets/bracket-torn-paper.png', 'assets/resultado-plantilla.jpeg',
  ...fs.readdirSync('assets/modes').map(name => 'assets/modes/' + name)
];
const hash = data => createHash('sha256').update(data).digest('hex');
const assets = Object.fromEntries([...new Set(files)].sort().map(file => [file, hash(fs.readFileSync(file))]));
const manifest = { version: hash(JSON.stringify(assets) + hash(fs.readFileSync('sw.js'))).slice(0, 20), assets };
const code = 'self.BRACKET_OFFLINE = ' + JSON.stringify(manifest, null, 2) + ';\n';
if (require.main === module) fs.writeFileSync('offline-assets.js', code);
module.exports = code;

// Keeps a copy of every built portable exe in releases/ so old versions
// are never lost when dist/ is overwritten by the next build.
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const releases = path.join(root, 'releases');
const name = `Spark ${pkg.version}.exe`;
const source = path.join(dist, name);
const target = path.join(releases, name);

if (!fs.existsSync(source)) {
  console.error(`No build found at ${source} - run "npm run dist" first.`);
  process.exit(1);
}

fs.mkdirSync(releases, { recursive: true });
if (fs.existsSync(target)) {
  console.log(`Already archived: ${target}`);
  process.exit(0);
}

fs.copyFileSync(source, target);
console.log(`Archived ${target}`);

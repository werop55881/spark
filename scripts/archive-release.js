// Keeps a copy of every build artifact in releases/ so old versions
// are never lost when dist/ is overwritten by the next build.
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const releases = path.join(root, 'releases');

// Portable exe (required), NSIS installer and update metadata (if built).
const artifacts = [`Spark ${pkg.version}.exe`, `Spark Setup ${pkg.version}.exe`, 'latest.yml'];

if (!fs.existsSync(path.join(dist, artifacts[0]))) {
  console.error(`No build found at ${path.join(dist, artifacts[0])} - run "npm run dist" first.`);
  process.exit(1);
}

fs.mkdirSync(releases, { recursive: true });
for (const name of artifacts) {
  const source = path.join(dist, name);
  const target = path.join(releases, name);
  if (!fs.existsSync(source)) continue;
  // latest.yml describes the newest build, so it is always overwritten.
  // Exes are kept: every version stays available.
  if (fs.existsSync(target) && name !== 'latest.yml') {
    console.log(`Already archived: ${target}`);
    continue;
  }
  fs.copyFileSync(source, target);
  console.log(`Archived ${target}`);
}

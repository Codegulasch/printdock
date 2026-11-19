// Stellt das PrintDock-Programm für den Installer zusammen: desktop/pd-server/ = Server + Abhängigkeiten.
// Aufruf: node scripts/prepare.js   (läuft auch in „npm run dist“)
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const repo = path.join(__dirname, '..', '..');
const target = path.join(__dirname, '..', 'pd-server');
// Gleiche Liste wie lib/updater.js (APP_FILES)
const FILES = ['server.js', 'launcher.js', 'camera.js', 'notify.js', 'package.json', 'package-lock.json', 'drivers', 'lib', 'public', 'dist', 'blueprints', 'helper', 'LICENSE'];

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
for (const f of FILES) {
  const src = path.join(repo, f);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(target, f), { recursive: true, filter: (p) => !/\.DS_Store$/.test(p) });
}
console.log('PrintDock-Dateien kopiert, installiere Abhängigkeiten …');
execSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: target, stdio: 'inherit' });

// Versionen abgleichen: der Installer trägt die Version von PrintDock
const pd = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version;
const pkgFile = path.join(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
if (pkg.version !== pd) {
  pkg.version = pd;
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`Version auf ${pd} gesetzt`);
}
console.log(`Fertig: ${target}`);

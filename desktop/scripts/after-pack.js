// electron-builder lässt node_modules bei extraResources weg – die Abhängigkeiten des Servers hier nachkopieren.
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  const res = context.packager.getResourcesDir(context.appOutDir);
  const src = path.join(__dirname, '..', 'pd-server', 'node_modules');
  const dest = path.join(res, 'printdock', 'node_modules');
  if (!fs.existsSync(src)) throw new Error('pd-server/node_modules fehlt – zuerst „npm run prepare-app“');
  fs.cpSync(src, dest, { recursive: true, dereference: true });
  console.log(`  • Abhängigkeiten kopiert nach ${dest}`);
};

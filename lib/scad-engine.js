// OpenSCAD-Engine aufbereiten: Das npm-Paket bringt die WebAssembly als riesigen Base64-Text in der JS-Datei mit
// und übersetzt sie bei JEDEM Start neu. Hier wird sie einmal herausgelöst:
//   openscad.wasm  – die Engine als Binärdatei (Browser: einmal laden und übersetzen, dann im Cache)
//   openscad.mjs   – das JS ohne Base64; die übersetzte Engine kommt über globalThis.__pdScadModule
// So startet jede Berechnung in Millisekunden statt mit erneutem Übersetzen – im Browser und auf dem Server.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function findModule() {
  const rel = path.join('openscad-wasm-prebuilt', 'dist', 'openscad.js');
  for (const dir of module.paths) {
    const p = path.join(dir, rel);
    if (fs.existsSync(p)) return p;
  }
  throw new Error('OpenSCAD fehlt – bitte „npm install“ ausführen');
}

let cache = null;
/** → { js: Buffer, wasm: Buffer, version } */
function engine() {
  if (cache) return cache;
  const src = fs.readFileSync(findModule(), 'utf8');
  const re = /function wasm\(imports\) \{\s*return _loadWasmModule\(0, null, '([A-Za-z0-9+/=]+)', imports\);\s*\}/;
  const m = re.exec(src);
  if (!m) throw new Error('OpenSCAD-Paket hat ein unerwartetes Format');
  const wasm = Buffer.from(m[1], 'base64');
  const js = Buffer.from(src.replace(re, 'function wasm(imports) { return globalThis.__pdScadModule; }'), 'utf8');
  cache = { js, wasm, version: crypto.createHash('sha1').update(wasm).digest('hex').slice(0, 12) };
  return cache;
}

/** Fürs Node-Worker: die umgebaute JS als Datei (ESM braucht einen Pfad) */
function nodeFiles(dir) {
  const e = engine();
  fs.mkdirSync(dir, { recursive: true });
  const js = path.join(dir, `openscad-${e.version}.mjs`);
  if (!fs.existsSync(js)) fs.writeFileSync(js, e.js);
  return { js, wasm: e.wasm, version: e.version };
}

module.exports = { engine, nodeFiles, findModule };

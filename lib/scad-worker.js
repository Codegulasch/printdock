// OpenSCAD (WebAssembly) in einem eigenen Thread: ein Auftrag = eine frische OpenSCAD-Instanz.
// Nachricht rein: { id, files: [{ path, data }], args: [...], outputs: ['/out.stl'] }
// Nachricht raus: { id, rc, ms, log: [...], outputs: { '/out.stl': Uint8Array } , error? }

const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

function findModule() {
  const rel = path.join('openscad-wasm-prebuilt', 'dist', 'openscad.js');
  for (const dir of module.paths) {
    const p = path.join(dir, rel);
    if (fs.existsSync(p)) return p;
  }
  throw new Error('OpenSCAD fehlt – bitte „npm install“ ausführen');
}

// Engine einmal übersetzen, danach startet jede Instanz ohne erneutes Übersetzen (siehe scad-engine.js)
let mod = null;
function load() {
  if (mod) return mod;
  try {
    const { nodeFiles } = require('./scad-engine');
    const e = nodeFiles(workerData?.engineDir || path.join(require('os').tmpdir(), 'printdock-scad'));
    // schon übersetzt vom Haupt-Thread mitgegeben? Dann nicht noch einmal übersetzen
    globalThis.__pdScadModule = workerData?.module ? Promise.resolve(workerData.module) : WebAssembly.compile(e.wasm);
    mod = import(pathToFileURL(e.js).href);
  } catch {
    mod = import(pathToFileURL(findModule()).href); // Rückfall: Originalpaket
  }
  return mod;
}

function mkdirs(FS, p) {
  const parts = p.split('/').filter(Boolean);
  let cur = '';
  for (const part of parts.slice(0, -1)) {
    cur += `/${part}`;
    try { FS.mkdir(cur); } catch { /* gibt es schon */ }
  }
}

parentPort.on('message', async (job) => {
  const log = [];
  const t0 = Date.now();
  try {
    const { createOpenSCAD } = await load();
    const o = await createOpenSCAD({ noInitialRun: true, print: (s) => log.push(s), printErr: (s) => log.push(s) });
    const m = o.getInstance();
    for (const f of job.files || []) {
      mkdirs(m.FS, f.path);
      m.FS.writeFile(f.path, f.data);
    }
    let rc = 0;
    try { rc = m.callMain(job.args); } catch (err) { rc = typeof err?.status === 'number' ? err.status : 1; if (!err?.status) log.push(`ERROR: ${err?.message || err}`); }
    const outputs = {};
    for (const p of job.outputs || []) {
      try { outputs[p] = m.FS.readFile(p); } catch { /* nicht erzeugt */ }
    }
    parentPort.postMessage({ id: job.id, rc, ms: Date.now() - t0, log, outputs });
  } catch (err) {
    parentPort.postMessage({ id: job.id, rc: 1, ms: Date.now() - t0, log, outputs: {}, error: err?.message || String(err) });
  }
});

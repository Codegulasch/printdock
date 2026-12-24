/* PrintDock – OpenSCAD im Browser (Web Worker, als Modul geladen).
   Bekommt beim Start die schon übersetzte Engine (WebAssembly.Module) und die Dateien (Schriften, Bibliothek),
   danach je Auftrag eine frische OpenSCAD-Instanz – ohne erneutes Laden oder Übersetzen. */

let createOpenSCAD = null;
let files = [];

function mkdirs(FS, p) {
  let cur = '';
  for (const part of p.split('/').filter(Boolean).slice(0, -1)) {
    cur += `/${part}`;
    try { FS.mkdir(cur); } catch { /* gibt es schon */ }
  }
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      // übersetzte Engine mitgegeben – sonst selbst laden (z. B. wenn der Browser sie nicht weiterreichen kann)
      globalThis.__pdScadModule = m.module ? Promise.resolve(m.module) : WebAssembly.compileStreaming(fetch(m.wasmUrl));
      await globalThis.__pdScadModule;
      ({ createOpenSCAD } = await import(m.jsUrl));
      files = m.files || [];
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'fail', error: err?.message || String(err) });
    }
    return;
  }
  if (m.type === 'run') {
    const log = [];
    const t0 = performance.now();
    try {
      const o = await createOpenSCAD({ noInitialRun: true, print: (s) => log.push(s), printErr: (s) => log.push(s) });
      const inst = o.getInstance();
      for (const f of [...files, ...(m.files || [])]) { mkdirs(inst.FS, f.path); inst.FS.writeFile(f.path, f.data); }
      const t1 = performance.now();
      let rc = 0;
      try { rc = inst.callMain(m.args); } catch (err) { rc = typeof err?.status === 'number' ? err.status : 1; if (!err?.status) log.push(`ERROR: ${err?.message || err}`); }
      const outputs = {};
      const transfer = [];
      for (const p of m.outputs || []) {
        try { const b = inst.FS.readFile(p); outputs[p] = b; transfer.push(b.buffer); } catch { /* nicht erzeugt */ }
      }
      self.postMessage({ type: 'done', id: m.id, rc, log, outputs, ms: Math.round(performance.now() - t1), setupMs: Math.round(t1 - t0) }, transfer);
    } catch (err) {
      self.postMessage({ type: 'done', id: m.id, rc: 1, log, outputs: {}, error: err?.message || String(err), ms: Math.round(performance.now() - t0) });
    }
  }
};

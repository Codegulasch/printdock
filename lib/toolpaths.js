// Modell aus den Druckbahnen: liest den G-code und behält nur die Außenkonturen, ausgedünnt auf höchstens 140 Schichten.
// Damit zeigen Dashboards (z. B. Hauslicht) genau das Teil, das gerade entsteht – auch wenn die Datei kein Netz mehr enthält.
//
// Ausgabe ist ein SVG: als Bild ist es eine einfache Ansicht für Home Assistant, in <metadata id="bahnen"> stecken die Zahlen
// (gzip + Base64): { v: 1, marke, mass: [x, y, z] mm, farben: [je Werkzeug], l: [{ z, v, w: [[werkzeug, dx, dy, dx, dy …]] }] }
// Punkte in Zehntelmillimetern, jeweils als Differenz zum vorigen Punkt. v = 1: Schicht hat Füllung (Deckfläche zeichnen).
//
// Das Lesen großer Dateien läuft in einem eigenen Thread, damit PrintDock währenddessen weiter antwortet.

const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const OUTER = /^(outer wall|external perimeter|wall-outer|overhang wall|overhang perimeter)$/i;
const IGNORE = /^(custom|skirt.*|brim|prime tower|wipe tower|prime-tower|support.*|ironing)$/i;
const LAYER = /^;\s*(LAYER_CHANGE|CHANGE_LAYER|LAYER:\s*-?\d+)/i;
const MAX_LAYERS = 140;
const MAX_POINTS = 24_000;
const MAX_SIZE = 600 * 1024 * 1024;

/** Douglas-Peucker ohne Rekursion, p = [x, y, x, y, …] */
function thin(p, eps) {
  const n = p.length / 2;
  if (n < 4) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = p[a * 2], ay = p[a * 2 + 1], dx = p[b * 2] - ax, dy = p[b * 2 + 1] - ay, len = Math.hypot(dx, dy);
    let max = 0, at = -1;
    for (let i = a + 1; i < b; i += 1) {
      const ex = p[i * 2] - ax, ey = p[i * 2 + 1] - ay;
      const d = len < 1e-6 ? Math.hypot(ex, ey) : Math.abs(ex * dy - ey * dx) / len;
      if (d > max) { max = d; at = i; }
    }
    if (max > eps) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i += 1) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}

/** Datenstrom des G-codes: Datei selbst oder die gewählte Platte im 3MF (wird beim Lesen entpackt) */
function openGcode(file, kind, plate) {
  if (kind !== '3mf') return fs.createReadStream(file);
  const zip = require('./zip').openZip(file);
  let e;
  let start;
  try {
    e = zip.entries.find((x) => new RegExp(`^Metadata/plate_${plate}\\.gcode$`, 'i').test(x.name));
    if (!e) throw new Error(`Platte ${plate} nicht in der Datei`);
    const fd = fs.openSync(file, 'r');
    try {
      const h = Buffer.alloc(30);
      fs.readSync(fd, h, 0, 30, e.offset);
      start = e.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
    } finally { fs.closeSync(fd); }
  } finally { zip.close(); }
  if (e.size > MAX_SIZE) throw new Error('G-code zu groß');
  const raw = fs.createReadStream(file, { start, end: start + e.compSize - 1 });
  if (e.method === 0) return raw;
  const inflate = zlib.createInflateRaw();
  raw.on('error', (err) => inflate.destroy(err));
  return raw.pipe(inflate);
}

async function readLayers(stream) {
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  const failed = new Promise((_, reject) => stream.on('error', reject));
  failed.catch(() => {});
  const layers = [];
  let x = 0, y = 0, z = 0, eLast = 0, relative = false, type = '', tool = 0;
  let layer = null, path = null, marks = false, next = false;
  const endPath = () => { if (path && layer && path.p.length >= 6) layer.paths.push({ t: path.t, p: thin(path.p, 0.08) }); path = null; };
  const word = (s, l) => { const i = s.indexOf(l); if (i < 0) return null; const v = parseFloat(s.slice(i + 1)); return Number.isFinite(v) ? v : null; };
  const read = async () => {
    for await (const line of rl) {
      const c = line.charCodeAt(0);
      if (c === 59) { // ;
        if (LAYER.test(line)) { marks = true; next = true; continue; }
        const m = /^;\s*(?:FEATURE|TYPE):\s*(.+?)\s*$/i.exec(line);
        if (m) type = m[1];
        continue;
      }
      if (c === 84 && /^T\d+\s*(;|$)/.test(line)) { const t = parseInt(line.slice(1), 10); if (t < 32 && t !== tool) { endPath(); tool = t; } continue; }
      if (c === 77) { if (/^M83\b/.test(line)) relative = true; else if (/^M82\b/.test(line)) relative = false; continue; }
      if (c !== 71) continue;
      const semi = line.indexOf(';');
      const s = semi >= 0 ? line.slice(0, semi) : line;
      if (/^G92\b/.test(s)) { const e = word(s, 'E'); if (e != null) eLast = e; continue; }
      const g = /^G([0-3])\s/.exec(s);
      if (!g) continue;
      const nx = word(s, 'X') ?? x, ny = word(s, 'Y') ?? y, e = word(s, 'E');
      z = word(s, 'Z') ?? z;
      let de = 0;
      if (e != null) { de = relative ? e : e - eLast; if (!relative) eLast = e; }
      const moved = nx !== x || ny !== y;
      if (de > 0 && (moved || g[1] > 1) && type && !IGNORE.test(type)) {
        if (!layer || (marks ? next : z > layer.z + 0.02)) { endPath(); layer = { z, full: false, paths: [] }; layers.push(layer); next = false; }
        if (z > layer.z) layer.z = z;
        if (OUTER.test(type)) {
          path ||= { t: tool, p: [x, y] };
          if (g[1] > 1) { // Bogen in kurze Stücke
            const cx = x + (word(s, 'I') ?? 0), cy = y + (word(s, 'J') ?? 0), r = Math.hypot(x - cx, y - cy);
            const a = Math.atan2(y - cy, x - cx);
            let b = Math.atan2(ny - cy, nx - cx);
            if (g[1] === '2' && b >= a) b -= 2 * Math.PI;
            if (g[1] === '3' && b <= a) b += 2 * Math.PI;
            const n = Math.max(1, Math.ceil(Math.abs(b - a) / 0.2));
            for (let k = 1; k < n; k += 1) path.p.push(cx + r * Math.cos(a + (b - a) * k / n), cy + r * Math.sin(a + (b - a) * k / n));
          }
          path.p.push(nx, ny);
        } else { endPath(); layer.full = true; }
      } else if (moved) endPath();
      x = nx;
      y = ny;
    }
    endPath();
  };
  await Promise.race([read(), failed]);
  return layers.filter((l) => l.paths.length);
}

function reduce(all, colors) {
  const step = Math.max(1, all.length / MAX_LAYERS);
  const pick = [];
  for (let i = 0; i < all.length - 1e-6; i += step) pick.push(all[Math.min(all.length - 1, Math.round(i + step) - 1)]);
  let eps = 0.15;
  let paths;
  for (;;) { // so lange gröber, bis die Datenmenge für kleine Tablets passt
    paths = pick.map((l) => l.paths.map((w) => ({ t: w.t, p: thin(w.p, eps) })));
    if (eps > 1.5 || paths.reduce((a, l) => a + l.reduce((b, w) => b + w.p.length / 2, 0), 0) <= MAX_POINTS) break;
    eps *= 1.4;
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const tools = new Set();
  for (const l of paths) for (const w of l) { tools.add(w.t); for (let i = 0; i < w.p.length; i += 2) { x0 = Math.min(x0, w.p[i]); x1 = Math.max(x1, w.p[i]); y0 = Math.min(y0, w.p[i + 1]); y1 = Math.max(y1, w.p[i + 1]); } }
  const l = pick.map((s, i) => ({
    z: Math.round(s.z * 100) / 100,
    v: s.full ? 1 : 0,
    w: paths[i].map((w) => {
      const r = [w.t];
      let px = 0, py = 0;
      for (let k = 0; k < w.p.length; k += 2) { const X = Math.round((w.p[k] - x0) * 10), Y = Math.round((w.p[k + 1] - y0) * 10); r.push(X - px, Y - py); px = X; py = Y; }
      return r;
    }),
  }));
  // Farben aus dem Slicer nur bei mehrfarbigen Teilen – sonst gilt das Filament, das wirklich eingelegt ist
  return { v: 1, mass: [x1 - x0, y1 - y0, all[all.length - 1].z].map((n) => Math.max(0.1, Math.round(n * 10) / 10)), farben: tools.size > 1 ? colors : [], l };
}

/** Einfache Ansicht für die Oberfläche von Home Assistant */
function drawing(m) {
  const [mx, my, mz] = m.mass;
  const c = Math.cos(0.5), s = Math.sin(0.5), k = 300 / Math.max(mx * c + my * s, mz * 0.94 + (mx * s + my * c) * 0.34);
  const step = Math.max(1, Math.ceil(m.l.length / 45));
  let d = '';
  for (let i = 0; i < m.l.length; i += step) for (const w of m.l[i].w) {
    let x = 0, y = 0;
    for (let j = 1; j < w.length; j += 2) {
      x += w[j]; y += w[j + 1];
      const a = x / 10 - mx / 2, b = y / 10 - my / 2;
      d += `${j === 1 ? 'M' : 'L'}${(200 + (a * c + b * s) * k).toFixed(0)} ${(200 - ((m.l[i].z - mz / 2) * 0.94 + (b * c - a * s) * 0.34) * k).toFixed(0)}`;
    }
  }
  return `<path d="${d}" fill="none" stroke="#2F6BEB" stroke-width="1"/>`;
}
const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">${inner}</svg>`;

async function build({ file, kind, plate, colors, mark }) {
  const layers = await readLayers(openGcode(file, kind, plate));
  if (!layers.length) throw new Error('Keine Außenwände im G-code gefunden');
  const m = { marke: mark, ...reduce(layers, colors) };
  return svg(`<metadata id="bahnen">${zlib.gzipSync(JSON.stringify(m), { level: 9 }).toString('base64')}</metadata>${drawing(m)}`);
}

/** Ersatz, wenn sich die Bahnen nicht lesen lassen: das Vorschaubild aus dem Slicer */
function fromThumb(buf, mark) {
  const type = buf[0] === 0xff ? 'jpeg' : 'png';
  return svg(`<metadata id="vorschau">${mark}</metadata><image width="400" height="400" href="data:image/${type};base64,${buf.toString('base64')}"/>`);
}

/** Modell als SVG-Text; opts = { file, kind: 'gcode' | '3mf', plate, colors: ['#rrggbb'], mark } */
function modelSvg(opts) {
  return new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { toolpaths: opts } });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('Zeitüberschreitung')); }, 180_000);
    const done = (fn, v) => { clearTimeout(timer); fn(v); };
    w.once('message', (r) => done(r.error ? reject : resolve, r.error ? new Error(r.error) : r.svg));
    w.once('error', (err) => done(reject, err));
    w.once('exit', () => done(reject, new Error('Abgebrochen')));
  });
}

if (!isMainThread && workerData?.toolpaths) build(workerData.toolpaths).then((r) => parentPort.postMessage({ svg: r }), (err) => parentPort.postMessage({ error: err.message }));

module.exports = { modelSvg, fromThumb };

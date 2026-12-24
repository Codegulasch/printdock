// Modelle (OpenSCAD) direkt in PrintDock: Code, Customizer, Vorschau, Druckdatei.
//
//   Modelle      .scad-Dateien mit Namen, Beschreibung und gespeicherten Vorlagen (Parameter-Sätze)
//   Customizer   Parameter liest OpenSCAD selbst aus (Kommentare über der Variable = Beschriftung,
//                /* [Gruppe] */, // [min:schritt:max], // [a:A, b:B]) – genau wie der Customizer am PC
//   Rendern      OpenSCAD 2025 als WebAssembly im eigenen Thread, Manifold (schnell), sonst CGAL
//   Bibliothek   eigene Bibliotheken (z. B. BOSL2) und Schriften, für alle Modelle sichtbar
//   Druckdatei   STL → Dateien, einem Teil zugeordnet; mit „Umslicen“ gleich für die Drucker slicen
//   Verkauf      personalisierte Teile: Text aus der Bestellung landet im Parameter (siehe personalize)
//
// OpenSCAD steht unter der GPL (v2 oder neuer); es läuft als eigenständiges Programm im Worker.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { store, DATA_DIR } = require('./store');
const files = require('./files');
const parts = require('./parts');
const { openZip } = require('./zip');

const DIR = path.join(DATA_DIR, 'scad');
const MODELS = path.join(DIR, 'modelle');
const LIB = path.join(DIR, 'bibliothek');
const CACHE = path.join(DIR, 'cache');
for (const p of [MODELS, LIB, CACHE]) fs.mkdirSync(p, { recursive: true });

const db = store('scad.json', {});
const d = db.data;
d.models ??= [];
d.generated ??= {}; // Hash der Werte → { partId, fileId } (personalisierte Teile nicht doppelt erzeugen)
d.settings = { backend: 'manifold', timeoutS: 120, ...(d.settings || {}) };

const httpError = (status, message) => Object.assign(new Error(message), { status });
const uid = () => crypto.randomUUID().slice(0, 8);
const now = () => new Date().toISOString();
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const LIB_EXT = /\.(scad|ttf|otf|stl|svg|dxf|dat|png|json|csv)$/i;
const FONT_EXT = /\.(ttf|otf)$/i;
const MAX_CODE = 2 * 1024 * 1024;
const MAX_LIB = 80 * 1024 * 1024;
const ASSETS = path.join(__dirname, 'assets');

const TEMPLATE = `// Schlüsselanhänger mit Namen – Beispiel für den Customizer.
// Kommentar über einer Variable = Beschriftung im Formular, /* [Gruppe] */ = Abschnitt,
// // [min:schritt:max] = Schieberegler, // [a:A, b:B] = Auswahl.

/* [Anhänger] */
// Text auf dem Anhänger
name = "Stefan";
// Schriftgröße (mm)
schriftgroesse = 10; // [5:1:20]
// Dicke der Grundplatte (mm)
dicke = 3; // [2:0.5:6]
// Schrift erhaben (mm)
schrifthoehe = 1.2; // [0.4:0.2:3]
// Form der Platte
form = "rund"; // [rund:Abgerundet, eckig:Eckig]

/* [Öse] */
// Öse für den Schlüsselring
oese = true;
// Innendurchmesser der Öse (mm)
oese_d = 5; // [3:0.5:10]

/* [Hidden] */
$fn = 48;
rand = 4;
breite = max(len(name) * schriftgroesse * 0.72, 20) + 2 * rand;
hoehe = schriftgroesse + 2 * rand;

module platte() {
  if (form == "rund") hull() for (x = [hoehe / 2, breite - hoehe / 2]) translate([x, hoehe / 2]) circle(d = hoehe);
  else square([breite, hoehe]);
}

difference() {
  union() {
    linear_extrude(dicke) platte();
    if (oese) translate([-oese_d / 2, hoehe / 2]) cylinder(d = oese_d + 5, h = dicke);
  }
  if (oese) translate([-oese_d / 2, hoehe / 2, -1]) cylinder(d = oese_d, h = dicke + 2);
}
translate([breite / 2, hoehe / 2, dicke])
  linear_extrude(schrifthoehe)
    text(name, size = schriftgroesse, font = "DejaVu Sans:style=Bold", halign = "center", valign = "center");
`;

// ================================================================ Worker

// Jeder Lauf bekommt einen eigenen Worker, der danach beendet wird: OpenSCAD gibt seinen Speicher
// (bei großen Modellen mehrere hundert MB) sonst nicht zuverlässig frei – auf einer kleinen VM
// (z. B. Home Assistant) kann das den ganzen PrintDock-Prozess vom System beenden lassen.
// Die Engine wird nur einmal übersetzt und jedem Worker mitgegeben.
let compiled = null;
let chain = Promise.resolve();

function engineModule() {
  if (!compiled) {
    compiled = (async () => {
      try { return await WebAssembly.compile(require('./scad-engine').engine().wasm); } catch { return null; }
    })();
  }
  return compiled;
}

/** Einen OpenSCAD-Lauf ausführen (nacheinander, mit Zeitlimit) */
function exec(job) {
  const run = async () => {
    const module = await engineModule();
    return new Promise((resolve, reject) => {
      const w = new Worker(path.join(__dirname, 'scad-worker.js'), { workerData: { engineDir: path.join(DIR, 'engine'), module } });
      let done = false;
      const finish = (fn, arg) => { if (done) return; done = true; clearTimeout(timer); w.terminate().catch(() => {}); fn(arg); };
      const timer = setTimeout(() => finish(reject, httpError(504, `Rendern dauert länger als ${d.settings.timeoutS} s – abgebrochen. Tipp: $fn kleiner oder weniger Teile.`)), d.settings.timeoutS * 1000);
      w.on('message', (msg) => finish(resolve, msg));
      w.on('error', (err) => finish(reject, httpError(500, `OpenSCAD abgestürzt: ${err.message}`)));
      w.on('exit', (code) => finish(reject, httpError(500, `OpenSCAD beendet (Code ${code}) – zu wenig Arbeitsspeicher?`)));
      w.postMessage({ ...job, id: 1 });
    });
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

// ================================================================ Dateien für einen Lauf

function walk(dir, base = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), rel));
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

let fontFiles = null;
function baseFiles() {
  fontFiles ??= ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf'].map((n) => ({ path: `/fonts/${n}`, data: fs.readFileSync(path.join(ASSETS, n)) }));
  const out = [...fontFiles, { path: '/etc/fonts/fonts.conf', data: Buffer.from('<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/fonts</dir><cachedir>/tmp/fc</cachedir></fontconfig>') }];
  for (const rel of walk(LIB)) {
    const data = fs.readFileSync(path.join(LIB, rel));
    out.push({ path: `/work/${rel}`, data });
    if (FONT_EXT.test(rel)) out.push({ path: `/fonts/${path.basename(rel)}`, data });
  }
  return out;
}

/**
 * Schriften + Bibliothek als ein Paket (fürs Rechnen im Browser):
 * [4 Byte Länge des Kopfs][Kopf: JSON [{ path, size }]][Daten hintereinander]
 */
function bundle() {
  const list = baseFiles();
  const head = Buffer.from(JSON.stringify(list.map((f) => ({ path: f.path, size: f.data.length }))));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  return { buf: Buffer.concat([len, head, ...list.map((f) => f.data)]), version: `${libVersion()}-${list.length}` };
}

function libVersion() {
  let v = '';
  for (const rel of walk(LIB)) { const st = fs.statSync(path.join(LIB, rel)); v += `${rel}:${st.size}:${st.mtimeMs};`; }
  return crypto.createHash('sha1').update(v).digest('hex').slice(0, 12);
}

/** Wert → OpenSCAD-Ausdruck für -D */
function literal(v) {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  if (Array.isArray(v)) return `[${v.map(literal).join(',')}]`;
  return `"${String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')}"`;
}

/** Nur bekannte Parameter, Typen passend zum Customizer */
function cleanValues(params, values = {}) {
  const out = {};
  for (const p of params || []) {
    if (!(p.name in values)) continue;
    let v = values[p.name];
    if (Array.isArray(p.initial)) v = (Array.isArray(v) ? v : []).slice(0, p.initial.length).map((x, i) => (Number.isFinite(Number(x)) ? Number(x) : p.initial[i]));
    else if (p.type === 'number') { v = Number(v); if (!Number.isFinite(v)) continue; if (p.min != null && v < p.min) v = p.min; if (p.max != null && v > p.max) v = p.max; }
    else if (p.type === 'boolean') v = v === true || v === 'true' || v === 1;
    else v = String(v ?? '').slice(0, 500);
    out[p.name] = v;
  }
  return out;
}

const LOG_NOISE = /Status:\s+NoError|Fontconfig|localization/i;
const LOG_KEEP = /^(ECHO|WARNING|ERROR|TRACE|DEPRECATED|Parser error|Execution aborted|Current top level object is empty|.*error)/i;
const tidyLog = (log) => log.filter((l) => LOG_KEEP.test(l) && !LOG_NOISE.test(l)).map((l) => l.replace(/in file \/work\//g, 'in ').replace(/\/work\/model\.scad/g, 'Modell')).slice(0, 200);

// ================================================================ Parameter und Rendern

/** Customizer-Parameter so, wie OpenSCAD sie liest */
async function readParams(code) {
  const r = await exec({ files: [...baseFiles(), { path: '/work/model.scad', data: Buffer.from(code) }], args: ['/work/model.scad', '-o', '/out.param'], outputs: ['/out.param'] });
  const out = r.outputs['/out.param'];
  const log = tidyLog(r.log);
  if (!out) return { parameters: [], log, error: log.find((l) => /error/i.test(l)) || 'Parameter konnten nicht gelesen werden' };
  try {
    const j = JSON.parse(Buffer.from(out).toString('utf8'));
    return { parameters: (j.parameters || []).map((p) => ({ ...p, group: p.group || 'Parameter' })), log };
  } catch {
    return { parameters: [], log, error: 'Parameter konnten nicht gelesen werden' };
  }
}

/**
 * Rendern → Binär-STL. Ergebnisse werden zwischengespeichert (gleicher Code, gleiche Werte, gleiche Bibliothek).
 * → { stl: Buffer, log, ms, cached, backend }
 */
async function render(code, values = {}, { params = null } = {}) {
  const defs = cleanValues(params || (await readParams(code)).parameters, values);
  const key = crypto.createHash('sha1').update(JSON.stringify([code, defs, libVersion(), d.settings.backend])).digest('hex');
  const cfile = path.join(CACHE, `${key}.stl`);
  if (fs.existsSync(cfile)) {
    const meta = (() => { try { return JSON.parse(fs.readFileSync(`${cfile}.json`, 'utf8')); } catch { return {}; } })();
    return { stl: fs.readFileSync(cfile), log: meta.log || [], ms: 0, cached: true, backend: meta.backend, key };
  }
  const args = ['/work/model.scad', '-o', '/out.stl', '--export-format', 'binstl'];
  for (const [k, v] of Object.entries(defs)) args.push('-D', `${k}=${literal(v)}`);
  const files0 = [...baseFiles(), { path: '/work/model.scad', data: Buffer.from(code) }];
  let backend = d.settings.backend;
  let r = await exec({ files: files0, args: backend === 'manifold' ? [...args, '--backend=manifold'] : args, outputs: ['/out.stl'] });
  if (!r.outputs['/out.stl'] && backend === 'manifold' && !r.log.some((l) => /Parser error|^ERROR: Assertion|Execution aborted/i.test(l))) {
    backend = 'cgal';
    r = await exec({ files: files0, args, outputs: ['/out.stl'] });
  }
  const log = tidyLog(r.log);
  const stl = r.outputs['/out.stl'] ? Buffer.from(r.outputs['/out.stl']) : null;
  if (!stl || stl.length < 84 || stl.readUInt32LE(80) === 0) {
    const msg = log.filter((l) => /error|empty|aborted/i.test(l)).slice(0, 3).join(' · ') || r.error || 'Kein 3D-Objekt erzeugt (leeres Ergebnis oder nur 2D)';
    throw Object.assign(httpError(422, msg), { log });
  }
  fs.writeFileSync(cfile, stl);
  fs.writeFileSync(`${cfile}.json`, JSON.stringify({ log, backend }));
  pruneCache();
  return { stl, log, ms: r.ms, cached: false, backend, key };
}

function pruneCache() {
  const list = fs.readdirSync(CACHE).filter((f) => f.endsWith('.stl')).map((f) => ({ f, t: fs.statSync(path.join(CACHE, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const x of list.slice(80)) { try { fs.unlinkSync(path.join(CACHE, x.f)); fs.unlinkSync(path.join(CACHE, `${x.f}.json`)); } catch { /* weg */ } }
}

/** Maße und Dreiecke einer Binär-STL */
function stlInfo(stl) {
  const n = stl.readUInt32LE(80);
  let mn = [Infinity, Infinity, Infinity];
  let mx = [-Infinity, -Infinity, -Infinity];
  let vol = 0;
  for (let i = 0; i < n; i += 1) {
    const o = 84 + i * 50 + 12;
    const v = [];
    for (let k = 0; k < 3; k += 1) {
      const p = [stl.readFloatLE(o + k * 12), stl.readFloatLE(o + k * 12 + 4), stl.readFloatLE(o + k * 12 + 8)];
      v.push(p);
      for (let a = 0; a < 3; a += 1) { if (p[a] < mn[a]) mn[a] = p[a]; if (p[a] > mx[a]) mx[a] = p[a]; }
    }
    vol += (v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0])) / 6;
  }
  const r1 = (x) => Math.round(x * 10) / 10;
  return { triangles: n, size: n ? [0, 1, 2].map((a) => r1(mx[a] - mn[a])) : [0, 0, 0], volumeCm3: Math.round(Math.abs(vol) / 100) / 10 };
}

// ================================================================ Modelle

const codePath = (id) => path.join(MODELS, `${id}.scad`);

function must(id) {
  const m = d.models.find((x) => x.id === id);
  if (!m) throw httpError(404, 'Modell nicht gefunden');
  return m;
}

function summary(m) {
  return { id: m.id, name: m.name, desc: m.desc || '', params: (m.params || []).length, presets: m.presets || [], at: m.at, error: m.paramError || null };
}

function list() {
  return { models: d.models.map(summary).sort((a, b) => a.name.localeCompare(b.name, 'de')), lib: libList(), libVersion: `${libVersion()}-${baseFilesCount()}`, settings: d.settings };
}

function get(id) {
  const m = must(id);
  return { ...summary(m), code: fs.existsSync(codePath(id)) ? fs.readFileSync(codePath(id), 'utf8') : '', parameters: m.params || [], log: m.paramLog || [] };
}

async function save(id, body = {}) {
  const prev = id ? must(id) : null;
  const code = body.code !== undefined ? String(body.code) : prev ? fs.readFileSync(codePath(prev.id), 'utf8') : TEMPLATE;
  if (Buffer.byteLength(code) > MAX_CODE) throw httpError(413, 'Der Code ist zu groß (max. 2 MB)');
  const m = prev || { id: uid(), presets: [], createdAt: now() };
  m.name = str(body.name ?? prev?.name, 120) || str(body.fileName, 120).replace(/\.scad$/i, '') || 'Neues Modell';
  if (body.desc !== undefined || !prev) m.desc = str(body.desc, 500);
  m.at = now();
  fs.writeFileSync(codePath(m.id), code);
  const p = await readParams(code);
  m.params = p.parameters;
  m.paramLog = p.log;
  m.paramError = p.error || null;
  if (!prev) d.models.push(m);
  db.save();
  return get(m.id);
}

function remove(id) {
  must(id);
  d.models = d.models.filter((m) => m.id !== id);
  try { fs.unlinkSync(codePath(id)); } catch { /* weg */ }
  db.save();
  return { ok: true };
}

function savePreset(id, body = {}) {
  const m = must(id);
  const name = str(body.name, 80);
  if (!name) throw httpError(400, 'Bitte einen Namen für die Vorlage angeben');
  const values = cleanValues(m.params, body.values || {});
  const prev = m.presets.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (prev) prev.values = values;
  else m.presets.push({ id: uid(), name, values });
  db.save();
  return get(id);
}

function removePreset(id, pid) {
  const m = must(id);
  m.presets = m.presets.filter((p) => p.id !== pid);
  db.save();
  return get(id);
}

/** Werte eines Modells: Standard ← Vorlage ← eigene Werte */
function valuesFor(m, { presetId, values } = {}) {
  const preset = presetId ? m.presets.find((p) => p.id === presetId) : null;
  return { ...(preset?.values || {}), ...(values || {}) };
}

async function renderModel(id, { code, values, presetId } = {}) {
  const m = must(id);
  const src = code !== undefined ? String(code) : fs.readFileSync(codePath(id), 'utf8');
  const params = code !== undefined ? (await readParams(src)).parameters : m.params;
  const r = await render(src, valuesFor(m, { presetId, values }), { params });
  return { ...r, info: stlInfo(r.stl) };
}

/** Druckdatei erzeugen: STL in die Dateien, einem Teil zugeordnet (neu oder vorhanden) */
async function exportModel(id, { values, presetId, partId, partName, fileName, stl } = {}) {
  const m = must(id);
  let r;
  if (Buffer.isBuffer(stl) && stl.length >= 84) {
    // schon im Browser gerechnet
    if (84 + stl.readUInt32LE(80) * 50 !== stl.length || stl.readUInt32LE(80) === 0) throw httpError(400, 'Ungültige STL-Datei');
    r = { stl, info: stlInfo(stl) };
  } else r = await renderModel(id, { values, presetId });
  const preset = presetId ? m.presets.find((p) => p.id === presetId) : null;
  const label = str(fileName, 120) || `${m.name}${preset ? ` – ${preset.name}` : ''}`;
  const f = await files.addFromBuffer(r.stl, `${label.replace(/[\\/:*?"<>|]+/g, '_')}.stl`, { source: 'openscad', note: `Aus Modell „${m.name}“ erzeugt`, dedupe: true, extra: { scad: { modelId: m.id, values: cleanValues(m.params, valuesFor(m, { presetId, values })) } } });
  let part = null;
  if (partId || partName) {
    part = parts.assignFile(f.id, partId ? { partId } : { partName: str(partName, 120) });
  }
  return { file: files.get(f.id) || f, part: part ? { id: part.id, name: part.name } : null, info: r.info };
}

// ================================================================ Bibliothek (Bibliotheken, Schriften)

function baseFilesCount() {
  const rels = walk(LIB);
  return 3 + rels.length + rels.filter((r) => FONT_EXT.test(r)).length;
}

function libList() {
  return walk(LIB).map((rel) => ({ name: rel, size: fs.statSync(path.join(LIB, rel)).size, font: FONT_EXT.test(rel) })).sort((a, b) => a.name.localeCompare(b.name));
}

function libSize() {
  return walk(LIB).reduce((a, rel) => a + fs.statSync(path.join(LIB, rel)).size, 0);
}

function safeRel(name) {
  const rel = String(name || '').replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').map((s) => s.replace(/[^\w.\- äöüÄÖÜß()+]/g, '_')).join('/');
  if (!rel) throw httpError(400, 'Ungültiger Dateiname');
  return rel;
}

/** Datei hochladen (.scad, Schrift, …) oder ZIP (wird mit Ordnern entpackt, z. B. BOSL2) */
function libAdd(name, buf) {
  const rel = safeRel(name);
  if (/\.zip$/i.test(rel)) {
    const tmp = path.join(DIR, `upload-${uid()}.zip`);
    fs.writeFileSync(tmp, buf);
    let n = 0;
    let total = libSize();
    try {
      const z = openZip(tmp);
      try {
        // gemeinsamen Oberordner wie „BOSL2-master/“ auf „BOSL2/“ kürzen
        const names = z.entries.filter((e) => !e.name.endsWith('/')).map((e) => e.name);
        const top = names.length && names.every((x) => x.split('/')[0] === names[0].split('/')[0]) && names[0].includes('/') ? names[0].split('/')[0] : null;
        const rename = top && /-(master|main|\d[\w.]*)$/i.test(top) ? top.replace(/-(master|main|\d[\w.]*)$/i, '') : top;
        for (const e of z.entries) {
          if (e.name.endsWith('/') || !LIB_EXT.test(e.name) || /(^|\/)(\.|__MACOSX)/.test(e.name)) continue;
          const data = z.read(e, 20 * 1024 * 1024);
          total += data.length;
          if (total > MAX_LIB) throw httpError(413, 'Bibliothek zu groß (max. 80 MB)');
          let r = safeRel(e.name);
          if (top && rename !== top) r = rename + r.slice(top.length);
          fs.mkdirSync(path.dirname(path.join(LIB, r)), { recursive: true });
          fs.writeFileSync(path.join(LIB, r), data);
          n += 1;
        }
      } finally { z.close(); }
    } finally { fs.unlinkSync(tmp); }
    if (!n) throw httpError(400, 'Im ZIP waren keine passenden Dateien (.scad, Schriften, …)');
    return { added: n, lib: libList() };
  }
  if (!LIB_EXT.test(rel)) throw httpError(415, 'Erlaubt sind .scad, Schriften (.ttf/.otf), .stl, .svg, .dxf, .png, .dat, .json, .csv oder ein ZIP');
  if (libSize() + buf.length > MAX_LIB) throw httpError(413, 'Bibliothek zu groß (max. 80 MB)');
  fs.mkdirSync(path.dirname(path.join(LIB, rel)), { recursive: true });
  fs.writeFileSync(path.join(LIB, rel), buf);
  return { added: 1, lib: libList() };
}

function libRemove(name) {
  const rel = safeRel(name);
  const p = path.join(LIB, rel);
  if (fs.existsSync(p) && fs.statSync(p).isFile()) fs.unlinkSync(p);
  else {
    // ganzen Ordner (z. B. „BOSL2“)
    const dir = path.join(LIB, rel.split('/')[0]);
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) fs.rmSync(dir, { recursive: true, force: true });
  }
  return { lib: libList() };
}

function saveSettings(body = {}) {
  if (['manifold', 'cgal'].includes(body.backend)) d.settings.backend = body.backend;
  if (body.timeoutS !== undefined) d.settings.timeoutS = Math.max(10, Math.min(900, Math.round(Number(body.timeoutS) || 120)));
  db.save();
  return d.settings;
}

// ================================================================ Verkauf: personalisierte Teile

/** Text aus der Bestellung für eine Quelle */
function sourceValue(src, it, o) {
  const name = String(o?.buyer?.name || '').trim();
  if (src === 'personalization') return it?.personalization || '';
  if (src === 'variant') return it?.variant || '';
  if (src === 'firstName') return name.split(/\s+/)[0] || '';
  if (src === 'name') return name;
  if (src === 'number') return String(o?.number || '');
  return null;
}

/** Werte für einen Bestellposten: Vorlage + verknüpfte Parameter */
function personalValues(spec, it, o) {
  const m = must(spec.modelId);
  const vals = valuesFor(m, { presetId: spec.presetId });
  for (const [param, src] of Object.entries(spec.bind || {})) {
    const v = sourceValue(src, it, o);
    if (v == null || v === '') continue;
    const p = m.params.find((x) => x.name === param);
    if (!p) continue;
    if (p.options?.length) {
      // Auswahl: passende Option über Wert oder Beschriftung (z. B. Variante „Farbe: Blau“ → „blau“)
      const t = String(v).toLowerCase();
      const hit = p.options.find((op) => t.includes(String(op.name).toLowerCase()) || t.includes(String(op.value).toLowerCase()));
      if (hit) vals[param] = hit.value;
    } else vals[param] = p.type === 'number' ? Number(String(v).replace(',', '.').match(/-?\d+(\.\d+)?/)?.[0] ?? p.initial) : v;
  }
  return cleanValues(m.params, vals);
}

/**
 * Teil für einen Bestellposten: gleiche Werte → dasselbe Teil (kein zweites Rendern).
 * → { partId, fileId, created }
 */
async function personalize(spec, it, o) {
  const m = must(spec.modelId);
  const values = personalValues(spec, it, o);
  const code = fs.readFileSync(codePath(m.id), 'utf8');
  const key = crypto.createHash('sha1').update(JSON.stringify([m.id, code, values])).digest('hex').slice(0, 16);
  const hit = d.generated[key];
  if (hit && parts.get(hit.partId) && files.get(hit.fileId)) return { ...hit, created: false, values };
  const bound = Object.keys(spec.bind || {}).map((k) => values[k]).filter((v) => v !== undefined && v !== '').join(' · ');
  const label = `${m.name}${bound ? `: ${String(bound).slice(0, 60)}` : ''}`;
  const part = parts.create(label);
  const r = await exportModel(m.id, { values, partId: part.id, fileName: label });
  d.generated[key] = { partId: part.id, fileId: r.file.id, modelId: m.id, at: now() };
  db.save();
  return { partId: part.id, fileId: r.file.id, created: true, values };
}

function modelRef(id) {
  const m = d.models.find((x) => x.id === id);
  return m ? { modelId: m.id, name: m.name } : null;
}

module.exports = { bundle, list, get, save, remove, savePreset, removePreset, renderModel, exportModel, libList, libAdd, libRemove, saveSettings, personalize, personalValues, modelRef, readParams, render, stlInfo, literal, TEMPLATE };

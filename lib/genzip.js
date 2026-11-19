// Generator-Teile aus einer Zip (z. B. ein ganzer Baukasten mit Bibliotheken) für den Import ins Druckportal aufbereiten.
// Teil = .scad mit Customizer-Reglern, Bibliothek = .scad ohne Regler, die per use/include eingebunden wird.
// Name und Kurztext kommen aus dem Kommentarkopf der Datei, das Material aus einem Regler „material“.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { openZip } = require('./zip');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const MAX_ZIP = 20 * 1024 * 1024;
const MAX_SCAD = 300 * 1024;
const LIB_NAME = /^[A-Za-z0-9_.-]{1,60}\.scad$/;

/** Regler wie im Generator: Zeilen „name = wert; // [spec]“ vor /* [Hidden] *\/ */
function countParams(src) {
  const hidden = src.search(/\/\*\s*\[Hidden\]\s*\*\//i);
  const head = hidden < 0 ? src : src.slice(0, hidden);
  return (head.match(/^\s*[A-Za-z_]\w*\s*=\s*[^;]+;\s*\/\/\s*\[[^\]]+\]/gm) || []).length;
}
const deps = (src) => [...new Set([...src.matchAll(/^\s*(?:use|include)\s*<([^>]+)>/gm)].map((m) => m[1].trim()))];

/** Name und Kurztext aus dem Kommentarkopf */
function header(src, file) {
  const lines = [];
  for (const raw of src.split('\n').slice(0, 30)) {
    const l = raw.trim();
    if (!l.startsWith('//')) { if (l) break; continue; }
    const txt = l.replace(/^\/\/+\s*/, '').trim();
    if (/^[=\-*_#~\s]*$/.test(txt)) { if (lines.length) lines.push(''); continue; }
    lines.push(txt);
  }
  const first = lines.find(Boolean) || '';
  const name = first
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s*[–—-]?\s*,?\s*parametrisch\s*$/i, '')
    .replace(/,\s*$/, '')
    .trim() || path.basename(file, '.scad').replace(/[_-]+/g, ' ');
  const rest = [];
  for (const l of lines.slice(lines.indexOf(first) + 1)) {
    if (!l) { if (rest.length) break; continue; }
    // Aufzählungen und Überschriften („Befestigung wählbar:“) gehören nicht in den Kurztext
    if (/^[-*•]\s/.test(l)) break;
    if (/:\s*$/.test(l) && l.length < 32) break; // z. B. „Befestigung wählbar:“
    rest.push(l);
  }
  let kurz = rest.join(' ').replace(/\s+/g, ' ').trim();
  if (kurz.length > 160) kurz = `${kurz.slice(0, 157).replace(/\s+\S*$/, '')} …`;
  return { name: name.slice(0, 80), kurz };
}
const materialOf = (src) => (src.match(/^\s*material\s*=\s*"([^"]+)"\s*;/m) || [])[1] || '';

const sessions = new Map(); // token -> { at, files: Map(name -> src) }

/**
 * Zip prüfen → { token, teile: [{ file, name, kurz, material, regler, libs, fehlt }], libs: [{ name, teile }], skipped: [] }
 * @param buf     Zip-Inhalt
 * @param have    Namen der Bibliotheken, die im Portal schon liegen
 */
function analyse(buf, have = []) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw httpError(400, 'Keine Datei erhalten');
  if (buf.length > MAX_ZIP) throw httpError(413, 'Die Zip ist zu groß (höchstens 20 MB)');
  const tmp = path.join(os.tmpdir(), `pd-gen-${process.pid}-${Date.now()}.zip`);
  fs.writeFileSync(tmp, buf);
  let z;
  const files = new Map();
  const skipped = [];
  try {
    try { z = openZip(tmp); } catch { throw httpError(400, 'Keine gültige Zip-Datei'); }
    for (const e of z.entries) {
      if (e.name.endsWith('/') || /(^|\/)(__MACOSX|\.)/.test(e.name) || !/\.scad$/i.test(e.name)) continue;
      const base = path.posix.basename(e.name);
      if (!LIB_NAME.test(base)) { skipped.push(`${e.name}: ungültiger Dateiname`); continue; }
      if (e.size > MAX_SCAD) { skipped.push(`${e.name}: größer als 300 KB`); continue; }
      const src = z.read(e, MAX_SCAD + 1).toString('utf8').replace(/\r\n/g, '\n');
      if (files.has(base) && files.get(base) !== src) { skipped.push(`${e.name}: gleicher Dateiname wie eine andere Datei mit anderem Inhalt`); continue; }
      files.set(base, src);
    }
  } finally {
    z?.close();
    fs.rmSync(tmp, { force: true });
  }
  if (!files.size) throw httpError(400, 'In der Zip ist keine .scad-Datei');

  const referenced = new Set([...files.values()].flatMap(deps));
  const teile = [];
  const libs = [];
  for (const [file, src] of files) {
    const n = countParams(src);
    if (!n || (referenced.has(file) && n === 0)) { libs.push(file); continue; }
    teile.push({ file, ...header(src, file), material: materialOf(src), regler: n });
  }
  // je Teil: gebrauchte Bibliotheken (verschachtelt) und was weder in der Zip noch im Portal liegt
  const known = new Set([...libs, ...have]);
  for (const t of teile) {
    const need = new Set();
    const fehlt = new Set();
    const todo = [files.get(t.file)];
    while (todo.length) {
      for (const d of deps(todo.pop())) {
        if (need.has(d) || fehlt.has(d)) continue;
        if (!known.has(d)) { fehlt.add(d); continue; }
        need.add(d);
        if (files.has(d)) todo.push(files.get(d));
      }
    }
    t.libs = [...need];
    t.fehlt = [...fehlt];
  }
  for (const [k, s] of sessions) if (Date.now() - s.at > 30 * 60_000) sessions.delete(k);
  const token = crypto.randomBytes(12).toString('hex');
  sessions.set(token, { at: Date.now(), files });
  teile.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return {
    token,
    teile,
    libs: libs.sort().map((name) => ({ name, teile: teile.filter((t) => t.libs.includes(name)).map((t) => t.name), inPortal: have.includes(name) })),
    skipped,
  };
}

function session(token) {
  const s = sessions.get(String(token || ''));
  if (!s) throw httpError(410, 'Die Zip ist nicht mehr da – bitte noch einmal hochladen');
  return s;
}

module.exports = { analyse, session, countParams, deps, header, materialOf };

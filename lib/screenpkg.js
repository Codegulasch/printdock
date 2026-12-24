'use strict';
// PrintDock Screen-Paket: eine hochgeladene printdock-screen-u1.tar.gz, die gekoppelte Screens
// auf Knopfdruck selbst laden und einspielen („Update über PrintDock“).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAX = 25 * 1024 * 1024;

function httpErr(status, msg) {
  return Object.assign(new Error(msg), { status });
}

// Tar-Archiv lesen: VERSION und das Programm müssen drin sein
function inspect(buf) {
  let tar;
  try {
    tar = zlib.gunzipSync(buf, { maxOutputLength: 80 * 1024 * 1024 });
  } catch {
    throw httpErr(400, 'Das ist keine printdock-screen-u1.tar.gz');
  }
  let version = null, program = false;
  for (let off = 0; off + 512 <= tar.length; ) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const name = (h.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '') + '/' + h.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')).replace(/^\//, '');
    const size = parseInt(h.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8) || 0;
    const body = tar.subarray(off + 512, off + 512 + size);
    if (/(^|\/)printdock-screen\/VERSION$/.test(name)) version = body.toString('utf8').trim();
    if (/(^|\/)printdock-screen\/printdock-screen$/.test(name) && size > 100000) program = true;
    off += 512 + Math.ceil(size / 512) * 512;
  }
  if (!program) throw httpErr(400, 'Im Paket fehlt das Programm – bitte die printdock-screen-u1.tar.gz aus der Lieferung nehmen');
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) throw httpErr(400, 'Im Paket fehlt die Versionsangabe (erst ab PrintDock Screen 0.6.0 enthalten)');
  return { version };
}

function newer(a, b) {
  const pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number);
  if (pb.length !== 3 || pb.some(Number.isNaN)) return true; // Screen ohne Versionsangabe: alt
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

class ScreenPackage {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'screen');
    this.file = path.join(this.dir, 'printdock-screen-u1.tar.gz');
    this.metaFile = path.join(this.dir, 'package.json');
    try {
      this.meta = JSON.parse(fs.readFileSync(this.metaFile, 'utf8'));
      if (!fs.existsSync(this.file)) this.meta = null;
    } catch {
      this.meta = null;
    }
  }
  view() {
    return this.meta ? { version: this.meta.version, size: this.meta.size, uploadedAt: this.meta.uploadedAt } : null;
  }
  save(buf) {
    if (!buf?.length) throw httpErr(400, 'Keine Datei empfangen');
    if (buf.length > MAX) throw httpErr(413, 'Paket ist zu groß');
    const { version } = inspect(buf);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file + '.tmp', buf);
    fs.renameSync(this.file + '.tmp', this.file);
    this.meta = { version, size: buf.length, uploadedAt: new Date().toISOString() };
    fs.writeFileSync(this.metaFile, JSON.stringify(this.meta, null, 2));
    return this.view();
  }
  remove() {
    try { fs.unlinkSync(this.file); } catch { /* weg */ }
    try { fs.unlinkSync(this.metaFile); } catch { /* weg */ }
    this.meta = null;
  }
  // Was bekommt ein Screen mit dieser Version angeboten?
  offerFor(screenVersion) {
    if (!this.meta || !screenVersion) return null;
    return newer(this.meta.version, screenVersion) ? { version: this.meta.version } : null;
  }
}

module.exports = { ScreenPackage, inspect, newer, MAX };

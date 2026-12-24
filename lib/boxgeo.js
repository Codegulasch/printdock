// Versandkartons: Zuschnitt (Schneiden, Rillen, Gravur) für den Laser – reine Geometrie, ohne Speicher.
//
// Koordinaten in mm, y zeigt nach oben. Der Zuschnitt liegt mit der Außenseite nach oben auf dem Laser:
// Rillen/Perforation und Gravur landen außen, alle Falze knicken vom Schnitt weg (so reißt nichts).
//
//   FEFCO 0427  Versandkarton mit Deckel (Steckdeckel, doppelte Seitenwände mit Laschen – ohne Kleber)
//   FEFCO 0201  Faltkarton (vier Wände, Klappen oben und unten, Klebelasche – mit Klebeband verschließen)
//
// Innenmaß L × B × H ist das, was hineinpasst. Zugaben für die Pappdicke t sind eingerechnet;
// Wellpappe gibt etwas nach, darum genügen einfache Zugaben (erst einen Probekarton lasern).

const ClipperLib = require('clipper-lib');
const fs = require('fs');
const path = require('path');

const SCALE = 1000; // Clipper rechnet mit ganzen Zahlen: 1 µm
const STYLES = {
  '0427': { label: 'Versandkarton mit Deckel (FEFCO 0427)', hint: 'Ohne Kleber, Deckel wird eingesteckt – der typische Etsy-Karton.' },
  '0201': { label: 'Faltkarton (FEFCO 0201)', hint: 'Vier Wände mit Klappen, Klebelasche – wird mit Klebeband verschlossen.' },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => Math.round(v * 100) / 100;
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const mirrorX = (poly, axis) => poly.map(([x, y]) => [2 * axis - x, y]).reverse();

function toPath(poly) {
  return poly.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
}
function fromPath(p) {
  return p.map((q) => [q.X / SCALE, q.Y / SCALE]);
}
function orient(poly, ccw = true) {
  const p = toPath(poly);
  return ClipperLib.Clipper.Orientation(p) === ccw ? p : p.reverse();
}

function circle(cx, cy, r, n = 48) {
  const out = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}

/** Teile vereinigen, Löcher abziehen → Umrisse (äußere Ringe gegen den Uhrzeigersinn, Löcher im Uhrzeigersinn) */
function outline(panels, holes = []) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(panels.map((p) => orient(p)), ClipperLib.PolyType.ptSubject, true);
  const union = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, union, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  if (!holes.length) return union;
  const d = new ClipperLib.Clipper();
  d.AddPaths(union, ClipperLib.PolyType.ptSubject, true);
  d.AddPaths(holes.map((p) => orient(p)), ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  d.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

/** Schnittbreite ausgleichen: Umriss um die halbe Schnittbreite größer, Löcher kleiner */
function kerfOffset(paths, kerf) {
  if (!kerf) return paths;
  const o = new ClipperLib.ClipperOffset(2, 0.01 * SCALE);
  o.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const out = new ClipperLib.Paths();
  o.Execute(out, (kerf / 2) * SCALE);
  return out;
}

function areaMm2(paths) {
  return paths.reduce((a, p) => a + ClipperLib.Clipper.Area(p), 0) / (SCALE * SCALE);
}

/** Rillen als Perforation: Schnitt – Steg – Schnitt …, an beiden Enden ein Steg, damit die Kante nicht einreißt */
function dashes([a, b], cut, gap) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1) return [];
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const step = cut + gap;
  const n = Math.max(1, Math.floor((len - gap) / step));
  const start = (len - (n * step - gap)) / 2;
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = start + i * step;
    out.push([[a[0] + ux * s, a[1] + uy * s], [a[0] + ux * (s + cut), a[1] + uy * (s + cut)]]);
  }
  return out;
}

// ================================================================ FEFCO 0427

function fefco0427({ L, W, H, t }) {
  const BL = L + 4 * t; // Boden: Innenbreite + Ohr + Innenwand je Seite
  const BW = W + t; // Boden: Innentiefe + Steckklappe des Deckels
  const Hw = H + t; // Wandhöhe ab Falz
  const crown = 2 * t; // oberer Rand der doppelten Seitenwand (Platz für das Ohr)
  const hi = Hw - t; // Innenwand
  const ein = t / 2;
  const ew = Math.max(8, BW / 2 - t); // Ohren an Vorder- und Rückwand
  const td = t + 1; // Laschen in den Boden
  const tw = clamp(BW * 0.2, 10, 30);
  const lx0 = 2 * t - 0.5; // Deckel: so breit wie der Innenraum, Staubklappen gehen innen herunter
  const lx1 = BL - lx0;
  const yL0 = BW + Hw;
  const yL1 = yL0 + BW + t;
  const th = Math.max(8, Math.min(Hw - 2 * t, 0.8 * Hw)); // Steckklappe
  const fw = Math.max(6, Hw - 2 * t); // Staubklappen am Deckel

  const panels = [];
  const creases = [];
  const holes = [];

  panels.push(rect(0, 0, BL, BW)); // Boden
  panels.push(rect(ein, -Hw, BL - ein, 0)); // Vorderwand
  panels.push(rect(ein, BW, BL - ein, BW + Hw)); // Rückwand
  creases.push([[ein, 0], [BL - ein, 0]], [[ein, BW], [BL - ein, BW]]);

  // Ohren an Vorder- und Rückwand (links; rechts gespiegelt)
  const earH = Hw - 2 * t;
  const ec = Math.min(ew * 0.35, earH * 0.35);
  const earFront = [[ein, -Hw + t], [ein, -t], [ein - ew + ec, -t], [ein - ew, -t - ec], [ein - ew, -Hw + t + ec], [ein - ew + ec, -Hw + t]];
  const earBack = earFront.map(([x, y]) => [x, BW - y]).reverse();
  for (const e of [earFront, earBack]) { panels.push(e, mirrorX(e, BL / 2)); }
  creases.push([[ein, -Hw + t], [ein, -t]], [[BL - ein, -Hw + t], [BL - ein, -t]], [[ein, BW + t], [ein, BW + Hw - t]], [[BL - ein, BW + t], [BL - ein, BW + Hw - t]]);

  // Doppelte Seitenwände: außen – Rand – innen, Laschen stecken im Boden
  const xi = -Hw - crown - hi;
  const tabs = BW < 70 ? [BW / 2] : [BW * 0.25, BW * 0.75];
  const left = [rect(-Hw, 0, 0, BW), rect(-Hw - crown, 0, -Hw, BW), rect(xi, 1, -Hw - crown, BW - 1)];
  for (const ty of tabs) left.push(rect(xi - td, ty - tw / 2, xi, ty + tw / 2));
  for (const p of left) panels.push(p, mirrorX(p, BL / 2));
  for (const ty of tabs) {
    const slot = rect(t - 0.2, ty - tw / 2 - 0.3, 2 * t + 0.2, ty + tw / 2 + 0.3);
    holes.push(slot, mirrorX(slot, BL / 2));
  }
  for (const [x, y0, y1] of [[0, 0, BW], [-Hw, 0, BW], [-Hw - crown, 1, BW - 1]]) creases.push([[x, y0], [x, y1]], [[BL - x, y0], [BL - x, y1]]);

  // Deckel mit Staubklappen und Steckklappe
  panels.push(rect(lx0, yL0, lx1, yL1));
  creases.push([[lx0, yL0], [lx1, yL0]]);
  const fy0 = yL0 + 2 * t;
  const fy1 = yL1 - 2 * t;
  const fc = Math.min(fw * 0.5, (fy1 - fy0) * 0.3);
  const flap = [[lx0, fy0], [lx0, fy1], [lx0 - fw, fy1 - fc], [lx0 - fw, fy0 + fc]].reverse();
  panels.push(flap, mirrorX(flap, BL / 2));
  creases.push([[lx0, fy0], [lx0, fy1]], [[lx1, fy0], [lx1, fy1]]);
  const tx0 = lx0 + 1;
  const tx1 = lx1 - 1;
  const tc = Math.min(th * 0.4, 15, (tx1 - tx0) * 0.2);
  panels.push([[tx0, yL1], [tx1, yL1], [tx1, yL1 + th - tc], [tx1 - tc, yL1 + th], [tx0 + tc, yL1 + th], [tx0, yL1 + th - tc]]);
  creases.push([[tx0, yL1], [tx1, yL1]]);

  // Griffmulde an der Vorderwand zum Öffnen
  const rn = Math.min(12, L / 6, Hw / 3);
  if (rn >= 5) holes.push(circle(BL / 2, -Hw, rn));

  return {
    panels, holes, creases,
    outer: { l: L + 6 * t, w: W + 3 * t, h: H + 2 * t },
    faces: {
      lid: { x0: lx0, y0: yL0, x1: lx1, y1: yL1, rot: 180 },
      front: { x0: ein, y0: -Hw, x1: BL - ein, y1: 0, rot: 180 },
    },
  };
}

// ================================================================ FEFCO 0201

function fefco0201({ L, W, H, t }) {
  const p = [L + t, W + t, L + t, W + t / 2];
  const xs = [0];
  for (const w of p) xs.push(xs[xs.length - 1] + w);
  const fh = (W + t) / 2; // Klappen treffen sich in der Mitte
  const Hb = H + 4 * t; // Wandhöhe (je zwei Klappenlagen oben und unten)
  const s = t + 1; // Schlitz zwischen den Klappen
  const gf = clamp(H * 0.25, 20, 35);
  const panels = [rect(0, fh, xs[4], fh + Hb)];
  const creases = [];
  for (let i = 0; i < 4; i++) {
    const a = xs[i] + (i === 0 ? 0 : s / 2);
    const b = xs[i + 1] - (i === 3 ? 0 : s / 2);
    panels.push(rect(a, 0, b, fh), rect(a, fh + Hb, b, fh + Hb + fh));
    creases.push([[a, fh], [b, fh]], [[a, fh + Hb], [b, fh + Hb]]);
  }
  for (let i = 1; i < 4; i++) creases.push([[xs[i], fh], [xs[i], fh + Hb]]);
  const gc = Math.min(gf * 0.6, 10);
  panels.push([[0, fh + 2], [0, fh + Hb - 2], [-gf, fh + Hb - 2 - gc], [-gf, fh + 2 + gc]].reverse());
  creases.push([[0, fh + 2], [0, fh + Hb - 2]]);
  return {
    panels, holes: [], creases,
    outer: { l: L + 2 * t, w: W + 2 * t, h: H + 4 * t },
    faces: {
      front: { x0: xs[2], y0: fh, x1: xs[3], y1: fh + Hb, rot: 0 },
      lid: { x0: xs[2], y0: fh + Hb, x1: xs[3], y1: fh + Hb + fh, rot: 0 },
    },
  };
}

// ================================================================ Gravur: Text als Umrisse

let FONT = null;
function font() {
  if (FONT) return FONT;
  const fontkit = require('@pdf-lib/fontkit');
  FONT = fontkit.create(fs.readFileSync(path.join(__dirname, 'assets', 'DejaVuSans-Bold.ttf')));
  return FONT;
}

/** Text → geschlossene Polygone (mm), Zeilen mit „|“ oder Zeilenumbruch, mittig in die Fläche, ggf. gedreht */
function textPolys(text, face, sizeMm = 10) {
  const lines = String(text || '').split(/\n|\|/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  if (!lines.length || !face) return [];
  const f = font();
  const cap = f.capHeight || f.unitsPerEm * 0.73;
  const fw = face.x1 - face.x0;
  const fhgt = face.y1 - face.y0;
  const widths = lines.map((l) => f.layout(l).positions.reduce((a, p) => a + p.xAdvance, 0));
  const lineGap = 1.5;
  // Größe an die Fläche anpassen (80 % Breite, 70 % Höhe)
  let k = sizeMm / cap;
  k = Math.min(k, (fw * 0.8) / Math.max(...widths), (fhgt * 0.7) / (cap * (lines.length + (lines.length - 1) * (lineGap - 1))));
  if (!(k > 0)) return [];
  const lh = cap * k * lineGap;
  const total = cap * k + lh * (lines.length - 1);
  const cx = (face.x0 + face.x1) / 2;
  const cy = (face.y0 + face.y1) / 2;
  const rot = ((face.rot || 0) * Math.PI) / 180;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const out = [];
  lines.forEach((line, li) => {
    const run = f.layout(line);
    let x = -widths[li] * k / 2;
    const baseY = total / 2 - cap * k - li * lh; // relativ zur Mitte
    run.glyphs.forEach((g, gi) => {
      const ox = x + run.positions[gi].xOffset * k;
      const oy = baseY + run.positions[gi].yOffset * k;
      let cur = null;
      let last = [0, 0];
      const tr = ([gx, gy]) => { const px = ox + gx * k; const py = oy + gy * k; return [cx + px * cos - py * sin, cy + px * sin + py * cos]; };
      const flush = () => { if (cur && cur.length > 2) out.push(cur.map(tr)); cur = null; };
      for (const c of g.path.commands) {
        const a = c.args;
        if (c.command === 'moveTo') { flush(); cur = [[a[0], a[1]]]; last = [a[0], a[1]]; }
        else if (c.command === 'lineTo') { cur?.push([a[0], a[1]]); last = [a[0], a[1]]; }
        else if (c.command === 'quadraticCurveTo') {
          for (let i = 1; i <= 6; i++) { const u = i / 6; const v = 1 - u; cur?.push([v * v * last[0] + 2 * v * u * a[0] + u * u * a[2], v * v * last[1] + 2 * v * u * a[1] + u * u * a[3]]); }
          last = [a[2], a[3]];
        } else if (c.command === 'bezierCurveTo') {
          for (let i = 1; i <= 8; i++) { const u = i / 8; const v = 1 - u; cur?.push([v ** 3 * last[0] + 3 * v * v * u * a[0] + 3 * v * u * u * a[2] + u ** 3 * a[4], v ** 3 * last[1] + 3 * v * v * u * a[1] + 3 * v * u * u * a[3] + u ** 3 * a[5]]); }
          last = [a[4], a[5]];
        } else if (c.command === 'closePath') flush();
      }
      flush();
      x += run.positions[gi].xAdvance * k;
    });
  });
  return out;
}

// ================================================================ Zusammenbauen

/**
 * Zuschnitt eines Kartons.
 *   spec:     { style, l, w, h }  (Innenmaß in mm)
 *   material: { thickness, kerf, crease: 'perf'|'score', perfCut, perfGap, gsm }
 *   engrave:  { text, size, face: 'lid'|'front' }
 * → { cut: [[[x,y]…]…], crease: [[[x,y],[x,y]]…], engrave: [poly…], bounds, size:{w,h}, outer, areaCm2, weightG }
 */
function build(spec, material = {}, engrave = null) {
  const t = clamp(Number(material.thickness) || 3, 0.3, 10);
  const dims = { L: Number(spec.l), W: Number(spec.w), H: Number(spec.h), t };
  for (const k of ['L', 'W', 'H']) if (!(dims[k] >= 10 && dims[k] <= 1000)) throw Object.assign(new Error('Innenmaße bitte zwischen 10 und 1000 mm'), { status: 400 });
  const style = STYLES[spec.style] ? spec.style : '0427';
  const g = style === '0201' ? fefco0201(dims) : fefco0427(dims);
  const shape = outline(g.panels, g.holes);
  const area = areaMm2(shape);
  const cut = kerfOffset(shape, clamp(Number(material.kerf) || 0, 0, 1)).map(fromPath);
  let crease = g.creases;
  if ((material.crease || 'perf') === 'perf') {
    const pc = clamp(Number(material.perfCut) || 4, 0.5, 50);
    const pg = clamp(Number(material.perfGap) || 4, 0.5, 50);
    crease = crease.flatMap((ln) => dashes(ln, pc, pg));
  }
  const engr = engrave?.text ? textPolys(engrave.text, g.faces[engrave.face] || g.faces.lid, Number(engrave.size) || 10) : [];
  // auf (0|0) schieben
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const p of cut) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const mv = (pts) => pts.map(([x, y]) => [r2(x - x0), r2(y - y0)]);
  return {
    style,
    cut: cut.map(mv),
    crease: crease.map(mv),
    engrave: engr.map(mv),
    size: { w: r2(x1 - x0), h: r2(y1 - y0) },
    outer: { l: r2(g.outer.l), w: r2(g.outer.w), h: r2(g.outer.h) },
    areaCm2: Math.round(area / 100),
    weightG: Math.round((area / 1e6) * (Number(material.gsm) || 500) * 10) / 10,
    cutLengthM: Math.round(cut.reduce((a, p) => a + p.reduce((s, q, i) => s + Math.hypot(q[0] - p[(i + 1) % p.length][0], q[1] - p[(i + 1) % p.length][1]), 0), 0) / 10) / 100,
  };
}

/** Wie viele Zuschnitte (w × h) passen auf einen Bogen? Raster, wahlweise um 90° gedreht */
function nest(size, sheet, count = 0) {
  const m = Number(sheet.margin) || 0;
  const gap = Number(sheet.gap) || 0;
  const W = sheet.w - 2 * m;
  const Ht = sheet.h - 2 * m;
  const fit = (w, h) => ({ nx: w > W ? 0 : Math.floor((W + gap) / (w + gap)), ny: h > Ht ? 0 : Math.floor((Ht + gap) / (h + gap)), w, h });
  const a = fit(size.w, size.h);
  const b = fit(size.h, size.w);
  const best = b.nx * b.ny > a.nx * a.ny ? { ...b, rot: 90 } : { ...a, rot: 0 };
  const max = best.nx * best.ny;
  const n = count > 0 ? Math.min(count, max) : max;
  const items = [];
  for (let i = 0; i < n; i++) {
    const cx = i % best.nx;
    const cy = Math.floor(i / best.nx);
    items.push({ x: m + cx * (best.w + gap), y: m + cy * (best.h + gap), rot: best.rot });
  }
  return { max, items, rot: best.rot };
}

/** Passt der Zuschnitt auf den Arbeitsbereich? (beide Ausrichtungen) */
function fitsBed(size, bed) {
  return (size.w <= bed.w && size.h <= bed.h) || (size.h <= bed.w && size.w <= bed.h);
}

module.exports = { build, nest, fitsBed, textPolys, STYLES };

/* PrintDock – Laser: Geometrie für Rippenlampe, Testraster und Steckprobe.
   Reine Rechnung ohne Speicher, dieselbe Datei im Browser (Vorschau) und im Server (Schnittdatei).
   Maße in mm, y zeigt nach oben. */
(function (root) {
  const clamp = (v, a, b, def) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : def; };

  // ================================================================ Lampe: Form

  const PRESETS = {
    tropfen: { label: 'Tropfen', pts: [[0, 64], [0.12, 96], [0.34, 128], [0.55, 112], [0.76, 70], [0.9, 60], [1, 66]] },
    kugel: { label: 'Kugel', pts: [[0, 66], [0.12, 108], [0.3, 134], [0.5, 142], [0.7, 134], [0.88, 108], [1, 66]] },
    vase: { label: 'Vase', pts: [[0, 92], [0.14, 112], [0.32, 104], [0.52, 74], [0.7, 66], [0.86, 92], [1, 128]] },
    zapfen: { label: 'Zapfen', pts: [[0, 60], [0.14, 124], [0.3, 136], [0.48, 120], [0.66, 98], [0.84, 76], [1, 62]] },
  };

  /** Eingaben begrenzen; das Ergebnis ist immer eine vollständige Beschreibung */
  function design(d = {}) {
    const base = PRESETS.tropfen.pts;
    const src = Array.isArray(d.pts) && d.pts.length >= 3 && d.pts.length <= 12 ? d.pts : base;
    let last = 0;
    const pts = src.map((p, i) => {
      const u = i === 0 ? 0 : i === src.length - 1 ? 1 : clamp(p?.[0], last + 0.04, 1 - 0.04 * (src.length - 1 - i), last + 0.04);
      last = u;
      return [Math.round(u * 1000) / 1000, Math.round(clamp(p?.[1], 40, 190, 100))];
    });
    return {
      pts,
      height: Math.round(clamp(d.height, 150, 500, 300)),
      ribs: Math.round(clamp(d.ribs, 10, 48, 28)),
      rings: Math.round(clamp(d.rings, 3, 8, 5)),
      depth: Math.round(clamp(d.depth, 20, 50, 30)),
      socket: Math.round(clamp(d.socket, 10, 60, 40)),
    };
  }

  /** Außenradius in Höhe z – glatte Kurve (Catmull-Rom) durch die Stützpunkte */
  function radius(d, z) {
    const pts = d.pts;
    const u = z / d.height;
    let i = 0;
    while (i < pts.length - 2 && u > pts[i + 1][0]) i++;
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const span = p2[0] - p1[0];
    const s = (u - p1[0]) / span;
    const m1 = ((p2[1] - p0[1]) / (p2[0] - p0[0])) * span;
    const m2 = ((p3[1] - p1[1]) / (p3[0] - p1[0])) * span;
    const s2 = s * s;
    const s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * p1[1] + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * p2[1] + (s3 - s2) * m2;
  }

  // ================================================================ Lampe: Teile

  const RING_OUT = 15; // Ring ragt so weit in die Rippe
  const RING_IN = 13; // Steg des Rings nach innen
  const FOOT = 18; // Abstand des untersten/obersten Rings zum Ende

  /** Ringe mit Lage und Radien: a innen, b außen, m Grund der Schlitze (Ring und Rippe treffen sich dort) */
  function ringSpecs(d) {
    return Array.from({ length: d.rings }, (_, k) => {
      const z = FOOT + ((d.height - 2 * FOOT) * k) / (d.rings - 1);
      const c = radius(d, z) - d.depth;
      const disc = k === 0; // unterster Ring ist die Scheibe für die Fassung
      return { n: k + 1, z, c, a: disc ? d.socket / 2 : c - RING_IN, b: c + RING_OUT, m: c + RING_OUT / 2, disc };
    });
  }

  /** Was an dieser Form nicht gebaut werden kann */
  function problems(d, ribMat, ringMat) {
    const out = [];
    const rings = ringSpecs(d);
    for (let z = 0; z <= d.height; z += 4) {
      if (radius(d, z) - d.depth < 24) { out.push({ code: 'thin', z: Math.round(z) }); break; }
    }
    for (const r of rings) {
      const pitch = (2 * Math.PI * r.m) / d.ribs;
      if (pitch < ribMat.thickness + 4) { out.push({ code: 'crowded', n: r.n }); break; }
    }
    if (rings[0].c - rings[0].a < 8) out.push({ code: 'socket' });
    const gap = (d.height - 2 * FOOT) / (d.rings - 1);
    if (gap < ringMat.thickness + 12) out.push({ code: 'rings' });
    return out;
  }

  /** Kontur einer Rippe: x = Abstand von der Mittelachse, y = Höhe */
  function ribPath(d, ringMat) {
    const w = Math.max(0.5, ringMat.thickness - ringMat.kerf);
    const inner = (z) => radius(d, z) - d.depth;
    const out = [];
    const STEP = 3;
    for (let z = 0; z < d.height; z += STEP) out.push([radius(d, z), z]);
    out.push([radius(d, d.height), d.height], [inner(d.height), d.height]);
    let z = d.height;
    for (const r of ringSpecs(d).reverse()) {
      const top = r.z + w / 2;
      const bot = r.z - w / 2;
      for (z -= STEP; z > top; z -= STEP) out.push([inner(z), z]);
      out.push([inner(top), top], [r.m, top], [r.m, bot], [inner(bot), bot]);
      z = bot;
    }
    for (z -= STEP; z > 0; z -= STEP) out.push([inner(z), z]);
    out.push([inner(0), 0]);
    return out;
  }

  const DIGITS = { // Ziffern als Strichzüge im Feld 4 × 7
    1: [[[1, 5.5], [3, 7], [3, 0]]],
    2: [[[0, 6], [1, 7], [3, 7], [4, 6], [4, 4.5], [0, 0], [4, 0]]],
    3: [[[0, 7], [4, 7], [1.8, 4.2], [4, 3], [4, 1], [3, 0], [0, 0]]],
    4: [[[3, 0], [3, 7], [0, 2], [4, 2]]],
    5: [[[4, 7], [0, 7], [0, 4], [3, 4], [4, 3], [4, 1], [3, 0], [0, 0]]],
    6: [[[4, 7], [1, 6], [0, 3], [0, 1], [1, 0], [3, 0], [4, 1], [4, 3], [3, 4], [0, 4]]],
    7: [[[0, 7], [4, 7], [1, 0]]],
    8: [[[1, 4], [0, 5], [0, 6], [1, 7], [3, 7], [4, 6], [4, 5], [3, 4], [1, 4], [0, 3], [0, 1], [1, 0], [3, 0], [4, 1], [4, 3], [3, 4]]],
  };

  /** Ring: Außenkontur mit Schlitzen, Loch und eingeritzte Nummer (1 = unten), Mittelpunkt 0/0 */
  function ringPaths(d, ring, ribMat) {
    const w = Math.max(0.5, ribMat.thickness - ribMat.kerf);
    const outer = [];
    const step = (Math.PI * 2) / d.ribs;
    const da = Math.asin(w / 2 / ring.b);
    for (let i = 0; i < d.ribs; i++) {
      const a = i * step;
      const P = (rad, off) => [Math.cos(a) * rad - Math.sin(a) * off, Math.sin(a) * rad + Math.cos(a) * off];
      outer.push(P(Math.cos(da) * ring.b, -w / 2), P(ring.m, -w / 2), P(ring.m, w / 2), P(Math.cos(da) * ring.b, w / 2));
      for (let k = 1; k < 8; k++) { const t = a + da + ((step - 2 * da) * k) / 8; outer.push([Math.cos(t) * ring.b, Math.sin(t) * ring.b]); }
    }
    const hole = [];
    for (let i = 0; i < 120; i++) { const t = -(i / 120) * Math.PI * 2; hole.push([Math.cos(t) * ring.a, Math.sin(t) * ring.a]); }
    // Nummer zwischen zwei Schlitzen, Fuß zeigt zur Mitte
    const t = step / 2;
    const size = 0.8;
    const rad = ring.m - 4 - 7 * size;
    const marks = (DIGITS[ring.n] || []).map((line) => line.map(([x, y]) => {
      const px = (x - 2) * size;
      const py = rad + y * size;
      return [px * Math.sin(t) + py * Math.cos(t), -px * Math.cos(t) + py * Math.sin(t)];
    }));
    return { outer, hole, marks };
  }

  // ================================================================ Bögen

  const length = (p, closed = true) => {
    let l = 0;
    for (let i = 0; i < p.length - (closed ? 0 : 1); i++) { const q = p[(i + 1) % p.length]; l += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); }
    return l;
  };
  const move = (p, dx, dy) => p.map(([x, y]) => [x + dx, y + dy]);
  const bbox = (p) => {
    const xs = p.map((q) => q[0]);
    const ys = p.map((q) => q[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };

  /** Rippen ineinander schieben: alle sind gleich geschwungen, darum genügt als Abstand die Rippenbreite */
  function ribSheets(d, ribMat, ringMat, s) {
    let path = ribPath(d, ringMat);
    let b = bbox(path);
    const W = s.sheet.w - 2 * s.margin;
    const H = s.sheet.h - 2 * s.margin;
    const gap = Math.max(1, Math.min(s.gap, 3));
    let turned = false;
    if (b.y1 - b.y0 > H || b.x1 - b.x0 > W) { // liegend
      path = path.map(([x, y]) => [y, -x]);
      b = bbox(path);
      turned = true;
    }
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    if (w > W + 0.01 || h > H + 0.01) return null;
    const pitch = d.depth + gap;
    const across = turned ? 1 : Math.floor((W - w) / pitch) + 1;
    const down = turned ? Math.floor((H - h) / pitch) + 1 : 1;
    const bands = turned ? Math.floor((W + gap) / (w + gap)) : Math.floor((H + gap) / (h + gap));
    const per = across * down * bands;
    const sheets = [];
    for (let i = 0; i < d.ribs; i++) {
      const j = i % per;
      if (j === 0) sheets.push({ kind: 'ribs', count: 0, cut: [], mark: [] });
      const in1 = turned ? down : across;
      const k = j % in1;
      const band = Math.floor(j / in1);
      const x = s.margin - b.x0 + (turned ? band * (w + gap) : k * pitch);
      const y = s.margin - b.y0 + (turned ? k * pitch : band * (h + gap));
      const sh = sheets[sheets.length - 1];
      sh.cut.push(move(path, x, y));
      sh.count++;
    }
    return sheets;
  }

  /** Ringe: kleine zuerst in freie Ringmitten, sonst nebeneinander auf den ersten Platz */
  function ringSheets(d, ribMat, s) {
    const rings = ringSpecs(d).sort((x, y) => y.b - x.b);
    const W = s.sheet.w - s.margin;
    const H = s.sheet.h - s.margin;
    const placed = [];
    const bins = [];
    for (const r of rings) {
      const host = placed.find((h) => !h.used && !h.disc && h.a > r.b + 2);
      if (host) { host.used = true; placed.push({ ...r, x: host.x, y: host.y, bin: host.bin }); continue; }
      if (2 * r.b > Math.min(W, H) - s.margin) return null;
      let spot = null;
      for (let bi = 0; !spot; bi++) {
        bins[bi] = bins[bi] || [];
        for (let y = s.margin + r.b; y <= H - r.b && !spot; y += 3) {
          for (let x = s.margin + r.b; x <= W - r.b; x += 3) {
            if (bins[bi].every((o) => Math.hypot(o.x - x, o.y - y) > o.b + r.b + 2)) { spot = { x, y, bin: bi }; break; }
          }
        }
      }
      const p = { ...r, ...spot };
      bins[spot.bin].push(p);
      placed.push(p);
    }
    return bins.map((_, bi) => {
      const here = placed.filter((p) => p.bin === bi);
      const sh = { kind: 'rings', count: here.length, cut: [], mark: [] };
      for (const p of here) {
        const q = ringPaths(d, p, ribMat);
        sh.cut.push(move(q.hole, p.x, p.y), move(q.outer, p.x, p.y));
        for (const m of q.marks) sh.mark.push(move(m, p.x, p.y));
      }
      return sh;
    });
  }

  /** Alles zur Lampe: Bögen, Kennzahlen, Probleme. settings: { sheet:{w,h}, margin, gap } */
  function lamp(input, ribMat, ringMat, settings) {
    const d = design(input);
    const issues = problems(d, ribMat, ringMat);
    const a = issues.length ? [] : ribSheets(d, ribMat, ringMat, settings);
    const b = issues.length ? [] : ringSheets(d, ribMat, settings);
    if (a === null) issues.push({ code: 'ribSize' });
    if (b === null) issues.push({ code: 'ringSize' });
    const sheets = issues.length ? [] : [...a, ...b];
    let cut = 0;
    for (const sh of sheets) for (const p of sh.cut) cut += length(p);
    const speed = (m) => m.laser.cut.speed / (m.laser.cut.passes || 1);
    let minutes = 0;
    for (const sh of sheets) for (const p of sh.cut) minutes += length(p) / speed(sh.kind === 'ribs' ? ribMat : ringMat);
    let max = 0;
    for (let z = 0; z <= d.height; z += 2) max = Math.max(max, radius(d, z));
    return { design: d, issues, sheets, parts: d.ribs + d.rings, cutM: cut / 1000, minutes, diameter: Math.round(2 * max), rings: ringSpecs(d) };
  }

  // ================================================================ Testraster und Steckprobe

  const TEST_N = 5;
  const nice = (v, step) => Math.max(step, Math.round(v / step) * step);

  /** Werte für ein Raster: weit (um die bisherigen Werte) oder fein (rund um ein gewähltes Feld) */
  function testValues(kind, speed, power, fine = false) {
    const step = kind === 'engrave' ? 100 : 25;
    const fs = fine ? [0.85, 0.925, 1, 1.075, 1.15] : [0.5, 0.75, 1, 1.5, 2];
    const fp = fine ? [10, 5, 0, -5, -10] : [30, 15, 0, -15, -30];
    const uniq = (list, gap) => { // an den Grenzen nicht fünfmal derselbe Wert
      const out = [...list];
      for (let i = 1; i < out.length; i++) if (out[i] <= out[i - 1]) out[i] = out[i - 1] + gap;
      return out;
    };
    const speeds = uniq(fs.map((f) => nice(speed * f, step)), step);
    const mid = Math.max(fine ? 11 : 31, Math.min(fine ? 90 : 70, power));
    const powers = uniq(fp.map((o) => Math.round(mid + o)).reverse(), 1); // aufsteigend, wie die Zeilen von unten nach oben
    return { speeds, powers };
  }

  /** Steckprobe: Platte mit fünf Schlitzen um die erwartete Breite, darunter 1–5 */
  const SLOT_OFFS = [-0.2, -0.1, 0, 0.1, 0.2];
  function fitTest(mat) {
    const widths = SLOT_OFFS.map((o) => Math.round(Math.max(0.4, mat.thickness - mat.kerf + o) * 100) / 100);
    const H = 34;
    const W = 110;
    const outline = [[0, 0], [W, 0], [W, H]];
    for (let i = widths.length - 1; i >= 0; i--) {
      const x = 15 + i * 20;
      outline.push([x + widths[i] / 2, H], [x + widths[i] / 2, H - 15], [x - widths[i] / 2, H - 15], [x - widths[i] / 2, H]);
    }
    outline.push([0, H]);
    const mark = [];
    for (let i = 0; i < widths.length; i++) for (const line of DIGITS[i + 1]) mark.push(line.map(([x, y]) => [15 + i * 20 - 2 + x, 6 + y]));
    return { widths, w: W, h: H, cut: [outline], mark };
  }

  const api = { PRESETS, design, radius, ringSpecs, ribPath, ringPaths, lamp, testValues, fitTest, TEST_N, length };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PD_LASER = api;
})(typeof window !== 'undefined' ? window : globalThis);

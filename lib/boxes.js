// Versandkartons aus Wellpappe – für den Laser (Snapmaker Ray, LightBurn).
//
//   Materialprofile  Dicke, Grammatur (fürs Gewicht), Schnittbreite, Rillen (Perforation oder angeritzt)
//                    und Laserwerte je Ebene (Gravur, Rillen, Schneiden)
//   Kartons          Bauart (FEFCO 0427 / 0201), Innenmaß, Material, Polster, Gravur
//   Ausgabe          LightBurn-Projekt (.lbrn2, Ebenen samt Werten), SVG oder DXF – einzeln, als Bogen
//                    oder für mehrere Bestellungen gemischt (jeder Karton mit eigener Gravur)
//   Versand          Außenmaß + Gewicht → passendes Format (z. B. DHL Kleinpaket), Vorschlag für die Höhe
//
// Ebenen wie in LightBurn: C00 schwarz = Gravur, C01 blau = Rillen, C02 rot = Schneiden.
// Reihenfolge beim Lasern: erst gravieren, dann rillen, zuletzt schneiden (sonst verrutscht das Teil).

const crypto = require('crypto');
const { store } = require('./store');
const geo = require('./boxgeo');

const db = store('kartons.json', {});
const d = db.data;
const uid = () => crypto.randomUUID().slice(0, 8);
const now = () => new Date().toISOString();
const httpError = (status, message) => Object.assign(new Error(message), { status });
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const num = (v, a, b, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : def; };

const LAYERS = [
  { key: 'engrave', index: 0, name: 'C00', color: '#000000', aci: 7, dxf: 'GRAVUR', label: 'Gravur' },
  { key: 'crease', index: 1, name: 'C01', color: '#0000FF', aci: 5, dxf: 'RILLEN', label: 'Rillen' },
  { key: 'cut', index: 2, name: 'C02', color: '#FF0000', aci: 1, dxf: 'SCHNITT', label: 'Schneiden' },
];

// Startwerte für einen 20-W-Diodenlaser – bitte mit einem Materialtest an deine Pappe anpassen
const DEFAULT_MATERIALS = [
  { id: 'wp3', name: 'Wellpappe 3 mm (B-Welle)', thickness: 3, gsm: 500, kerf: 0.2, creaseMode: 'perf', perfCut: 4, perfGap: 4,
    laser: { cut: { speed: 600, power: 100, passes: 1 }, crease: { speed: 600, power: 100, passes: 1 }, engrave: { speed: 6000, power: 25, interval: 0.1 } } },
  { id: 'wp15', name: 'Wellpappe 1,5 mm (E-Welle)', thickness: 1.5, gsm: 380, kerf: 0.15, creaseMode: 'score', perfCut: 3, perfGap: 3,
    laser: { cut: { speed: 1200, power: 100, passes: 1 }, crease: { speed: 4000, power: 15, passes: 1 }, engrave: { speed: 6000, power: 20, interval: 0.1 } } },
];
const DEFAULT_FORMATS = [
  { id: 'kp', name: 'DHL Kleinpaket', l: 353, w: 250, h: 80, maxG: 1000, product: 'V62KP' },
  { id: 'pak', name: 'DHL Paket', l: 1200, w: 600, h: 600, maxG: 31500, product: 'V01PAK' },
];

d.materials ??= DEFAULT_MATERIALS.map((m) => ({ ...m }));
// Holz für Lampen und andere Werkstücke, einmalig in dieselbe Liste (ab 0.41)
if (!d.woodAdded) {
  const wood = (id, name, thickness, gsm, color, speed) => ({ id, name, thickness, gsm, color, kerf: 0.12, creaseMode: 'score', perfCut: 3, perfGap: 3,
    laser: { cut: { speed, power: 100, passes: 1 }, crease: { speed: 4000, power: 15, passes: 1 }, engrave: { speed: 6000, power: 30, interval: 0.1 } } });
  for (const m of [wood('birke3', 'Birke Sperrholz 3 mm', 3, 2100, '#dcb98a', 400), wood('pappel4', 'Pappel Sperrholz 4 mm', 4, 1800, '#e8d5b0', 400)]) {
    if (!d.materials.some((x) => x.id === m.id)) d.materials.push(m);
  }
  d.woodAdded = true;
  db.save();
}
d.boxes ??= [];
d.settings = {
  bed: { w: 600, h: 400 }, // Snapmaker Ray: 600 × 400 mm
  sheet: { w: 600, h: 400 }, // Pappbogen (Standard: ganzer Arbeitsbereich)
  margin: 5,
  gap: 4,
  template: 'Danke, {vorname}!',
  engraveSize: 12,
  engraveFace: 'lid',
  formats: DEFAULT_FORMATS.map((f) => ({ ...f })),
  ...(d.settings || {}),
};

class Boxes {
  constructor(ctx = {}) {
    this.ctx = ctx;
  }

  save() {
    db.save();
    this.ctx.broadcast?.('sales', null);
  }

  // ================================================================ Ansicht

  view() {
    return {
      settings: d.settings,
      materials: d.materials,
      boxes: d.boxes.map((b) => { const i = this.info(b); let thumb = ''; try { const g = this.geomOf(b); thumb = this.svg([{ geom: g, x: 0, y: 0, rot: 0 }], g.size, { preview: true }); } catch { /* Maße ungültig */ } return { ...i, thumb }; }),
      styles: Object.entries(geo.STYLES).map(([value, s]) => ({ value, ...s })),
      layers: LAYERS.map(({ key, name, color, label }) => ({ key, name, color, label })),
    };
  }

  /** Materialliste und Bogenmaße ohne die Vorschaubilder der Kartons */
  materialList() {
    return d.materials;
  }

  settingsView() {
    return d.settings;
  }

  material(id) {
    return d.materials.find((m) => m.id === id) || d.materials[0] || DEFAULT_MATERIALS[0];
  }

  get(id) {
    return d.boxes.find((b) => b.id === id) || null;
  }

  must(id) {
    const b = this.get(id);
    if (!b) throw httpError(404, 'Karton nicht gefunden');
    return b;
  }

  geomOf(spec, engrave = null) {
    const m = this.material(spec.materialId);
    if (!engrave) {
      const key = JSON.stringify([spec.style, spec.l, spec.w, spec.h, m]);
      this.cache ??= new Map();
      if (this.cache.has(key)) return this.cache.get(key);
      if (this.cache.size > 200) this.cache.clear();
      const g = geo.build(spec, { thickness: m.thickness, kerf: m.kerf, crease: m.creaseMode, perfCut: m.perfCut, perfGap: m.perfGap, gsm: m.gsm });
      this.cache.set(key, g);
      return g;
    }
    return geo.build(spec, { thickness: m.thickness, kerf: m.kerf, crease: m.creaseMode, perfCut: m.perfCut, perfGap: m.perfGap, gsm: m.gsm }, engrave);
  }

  /** Kennzahlen eines Kartons: Zuschnitt, Außenmaß, Gewicht, Arbeitsbereich, Versandformat */
  info(b, geom = null) {
    let g = geom;
    try { g ??= this.geomOf(b); } catch (err) { return { ...b, error: err.message }; }
    const s = d.settings;
    const fits = geo.fitsBed(g.size, s.bed);
    const perSheet = geo.nest(g.size, { ...s.sheet, margin: s.margin, gap: s.gap }).max;
    return {
      ...b,
      material: this.material(b.materialId).name,
      size: g.size,
      outer: g.outer,
      boxG: g.weightG,
      areaCm2: g.areaCm2,
      cutLengthM: g.cutLengthM,
      fitsBed: fits,
      perSheet,
      ship: this.shipFormat(g.outer, g.weightG + (b.padG || 0), b),
    };
  }

  /** Erstes (günstigstes) Versandformat, in das Außenmaß und Gewicht passen – plus Tipp, falls knapp daneben */
  shipFormat(outer, weightG, spec = null) {
    const fmts = d.settings.formats || [];
    const fitsDims = (o, f) => { const a = [o.l, o.w, o.h].sort((x, y) => y - x); const b = [f.l, f.w, f.h].sort((x, y) => y - x); return a.every((v, i) => v <= b[i]); };
    const fit = fmts.find((f) => fitsDims(outer, f) && weightG <= f.maxG) || null;
    let hint = null;
    const first = fmts[0];
    if (first && fit !== first && spec?.l) {
      const allow = outer.h - spec.h;
      if (weightG > first.maxG) hint = { format: first.name, text: `zu schwer für ${first.name} (${Math.round(weightG)} von ${first.maxG} g)` };
      else {
        for (let h = Math.floor(spec.h) - 1; h >= 10; h--) {
          if (fitsDims({ ...outer, h: h + allow }, first)) { hint = { format: first.name, maxH: h, text: `mit Innenhöhe ${h} mm passt er als ${first.name}` }; break; }
        }
        if (!hint) hint = { format: first.name, text: `zu groß für ${first.name} (höchstens ${first.l} × ${first.w} × ${first.h} mm außen)` };
      }
    }
    return { format: fit ? { id: fit.id, name: fit.name, product: fit.product || null } : null, hint };
  }

  // ================================================================ Speichern

  saveBox(id, body = {}) {
    const prev = id ? this.must(id) : null;
    for (const k of ['l', 'w', 'h']) {
      if (body[k] === undefined && prev) continue;
      const v = Number(body[k]);
      if (!(v >= 10 && v <= 1000)) throw httpError(400, 'Innenmaße bitte zwischen 10 und 1000 mm');
    }
    const b = {
      id: prev?.id || uid(),
      name: str(body.name ?? prev?.name, 80) || 'Karton',
      style: geo.STYLES[body.style] ? body.style : prev?.style || '0427',
      l: num(body.l ?? prev?.l, 10, 1000, 150),
      w: num(body.w ?? prev?.w, 10, 1000, 100),
      h: num(body.h ?? prev?.h, 10, 1000, 50),
      materialId: d.materials.some((m) => m.id === body.materialId) ? body.materialId : prev?.materialId || d.materials[0]?.id,
      padG: num(body.padG ?? prev?.padG, 0, 5000, 10),
      engraveFace: ['lid', 'front', 'none'].includes(body.engraveFace) ? body.engraveFace : prev?.engraveFace || d.settings.engraveFace,
      engraveText: str(body.engraveText ?? prev?.engraveText, 200),
      note: str(body.note ?? prev?.note, 300),
      at: now(),
    };
    this.geomOf(b); // prüft die Maße
    if (prev) Object.assign(prev, b);
    else d.boxes.push(b);
    this.save();
    return this.info(prev || b);
  }

  removeBox(id) {
    this.must(id);
    d.boxes = d.boxes.filter((b) => b.id !== id);
    this.save();
    return { ok: true };
  }

  saveMaterial(id, body = {}) {
    const prev = id ? d.materials.find((m) => m.id === id) : null;
    if (id && !prev) throw httpError(404, 'Material nicht gefunden');
    const L = body.laser || {};
    const P = prev?.laser || DEFAULT_MATERIALS[0].laser;
    const lay = (k) => ({
      speed: num(L[k]?.speed ?? P[k]?.speed, 1, 100000, P[k]?.speed || 1000),
      power: num(L[k]?.power ?? P[k]?.power, 0, 100, P[k]?.power || 50),
      ...(k === 'engrave' ? { interval: num(L[k]?.interval ?? P[k]?.interval, 0.02, 2, 0.1) } : { passes: Math.round(num(L[k]?.passes ?? P[k]?.passes, 1, 20, 1)) }),
    });
    const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : prev?.color;
    const m = {
      ...(prev || {}), // Testraster und Prüfstand bleiben beim Bearbeiten erhalten
      id: prev?.id || uid(),
      ...(color ? { color } : {}),
      name: str(body.name ?? prev?.name, 80) || 'Pappe',
      thickness: num(body.thickness ?? prev?.thickness, 0.3, 10, 3),
      gsm: num(body.gsm ?? prev?.gsm, 50, 3000, 500),
      kerf: num(body.kerf ?? prev?.kerf, 0, 1, 0.2),
      creaseMode: ['perf', 'score'].includes(body.creaseMode) ? body.creaseMode : prev?.creaseMode || 'perf',
      perfCut: num(body.perfCut ?? prev?.perfCut, 0.5, 50, 4),
      perfGap: num(body.perfGap ?? prev?.perfGap, 0.5, 50, 4),
      laser: { cut: lay('cut'), crease: lay('crease'), engrave: lay('engrave') },
    };
    if (prev) Object.assign(prev, m);
    else d.materials.push(m);
    this.save();
    return this.view();
  }

  removeMaterial(id) {
    if (d.materials.length <= 1) throw httpError(409, 'Mindestens ein Material muss bleiben');
    const used = d.boxes.filter((b) => b.materialId === id);
    if (used.length) throw httpError(409, `Wird noch von ${used.map((b) => b.name).join(', ')} benutzt`);
    d.materials = d.materials.filter((m) => m.id !== id);
    this.save();
    return this.view();
  }

  saveSettings(body = {}) {
    const s = d.settings;
    const wh = (v, prev) => ({ w: num(v?.w ?? prev.w, 50, 3000, prev.w), h: num(v?.h ?? prev.h, 50, 3000, prev.h) });
    if (body.bed) s.bed = wh(body.bed, s.bed);
    if (body.sheet) s.sheet = wh(body.sheet, s.sheet);
    if (body.margin !== undefined) s.margin = num(body.margin, 0, 50, 5);
    if (body.gap !== undefined) s.gap = num(body.gap, 0, 50, 4);
    if (body.template !== undefined) s.template = str(body.template, 200);
    if (body.engraveSize !== undefined) s.engraveSize = num(body.engraveSize, 3, 80, 12);
    if (['lid', 'front', 'none'].includes(body.engraveFace)) s.engraveFace = body.engraveFace;
    if (Array.isArray(body.formats)) {
      s.formats = body.formats.slice(0, 10).map((f) => ({
        id: str(f.id, 20) || uid(), name: str(f.name, 60) || 'Format',
        l: num(f.l, 1, 3000, 353), w: num(f.w, 1, 3000, 250), h: num(f.h, 1, 3000, 80), maxG: num(f.maxG, 1, 100000, 1000),
        product: str(f.product, 20) || null,
      }));
    }
    this.save();
    return this.view();
  }

  // ================================================================ Gravurtext

  /** Platzhalter: {vorname} {name} {nummer} {shop} {datum} */
  fillTemplate(tpl, o = {}, extra = {}) {
    const name = String(o.buyer?.name || '').trim();
    const vals = { vorname: name.split(/\s+/)[0] || '', name, nummer: o.number || '', shop: extra.shop || '', datum: new Date().toLocaleDateString('de-DE') };
    return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m)).replace(/\s+,/g, ',').trim();
  }

  engraveFor(b, text) {
    const face = b.engraveFace || d.settings.engraveFace;
    if (face === 'none' || !String(text || '').trim()) return null;
    return { text, face, size: d.settings.engraveSize };
  }

  // ================================================================ Dateien

  /** Zuschnitt eines Kartons: count = Anzahl (0 = Bogen füllen), text = Gravur */
  file(id, { format = 'lbrn2', count = 1, text = '' } = {}) {
    const b = this.must(id);
    const geom = this.geomOf(b, this.engraveFor(b, text));
    const s = d.settings;
    const n = Math.max(0, Math.min(200, Math.round(Number(count) || 0)));
    let items;
    let sheet;
    if (n === 1) {
      items = [{ geom, x: s.margin, y: s.margin, rot: 0 }];
      sheet = { w: geom.size.w + 2 * s.margin, h: geom.size.h + 2 * s.margin };
    } else {
      const nest = geo.nest(geom.size, { ...s.sheet, margin: s.margin, gap: s.gap }, n);
      if (!nest.items.length) throw httpError(400, `Der Zuschnitt (${geom.size.w} × ${geom.size.h} mm) passt nicht auf den Bogen (${s.sheet.w} × ${s.sheet.h} mm)`);
      items = nest.items.map((p) => ({ geom, ...p }));
      sheet = s.sheet;
    }
    const base = `${b.name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}_${b.l}x${b.w}x${b.h}`;
    return this.render({ items, sheet, material: this.material(b.materialId), format, name: n === 1 ? base : `${base}_${items.length}x` });
  }

  /**
   * Mehrere Kartons (z. B. für mehrere Bestellungen, jeder mit eigener Gravur) auf Bögen verteilen.
   *   list: [{ boxId, text, ref }] → { sheets: [{ items:[{ ref, boxId, x, y, rot, w, h }] }], skipped }
   */
  plan(list) {
    const s = d.settings;
    const W = s.sheet.w - 2 * s.margin;
    const H = s.sheet.h - 2 * s.margin;
    const parts = [];
    const skipped = [];
    for (const it of list) {
      const b = this.get(it.boxId);
      if (!b) { skipped.push({ ref: it.ref, why: 'Kein Karton' }); continue; }
      const geom = this.geomOf(b, this.engraveFor(b, it.text));
      // liegend (kürzere Seite als Höhe), wenn das auf den Bogen passt
      let { w, h } = geom.size;
      let rot = 0;
      if ((h > w && h <= W) || w > W) { [w, h] = [h, w]; rot = 90; }
      if (w > W || h > H) { skipped.push({ ref: it.ref, why: `passt nicht auf den Bogen (${geom.size.w} × ${geom.size.h} mm)` }); continue; }
      parts.push({ ...it, geom, w, h, rot });
    }
    // Regale: nach Höhe sortiert, links nach rechts, dann nächste Reihe, dann nächster Bogen
    parts.sort((a, b) => b.h - a.h);
    const sheets = [];
    let cur = null;
    for (const p of parts) {
      let placed = false;
      for (const sh of sheets) {
        for (const row of sh.rows) {
          if (row.x + p.w <= W && p.h <= row.h) { sh.items.push({ ...p, x: s.margin + row.x, y: s.margin + row.y }); row.x += p.w + s.gap; placed = true; break; }
        }
        if (placed) break;
        const top = sh.rows.length ? sh.rows[sh.rows.length - 1].y + sh.rows[sh.rows.length - 1].h + s.gap : 0;
        if (top + p.h <= H) { sh.rows.push({ y: top, h: p.h, x: p.w + s.gap }); sh.items.push({ ...p, x: s.margin, y: s.margin + top }); placed = true; break; }
      }
      if (!placed) { cur = { rows: [{ y: 0, h: p.h, x: p.w + s.gap }], items: [{ ...p, x: s.margin, y: s.margin }] }; sheets.push(cur); }
    }
    return { sheets, skipped };
  }

  renderPlan(sheet, { format = 'lbrn2', name = 'Kartons' } = {}) {
    // gemischte Materialien: Werte des ersten Kartons (der Bogen ist ja eine Pappe)
    const mat = this.material(this.get(sheet.items[0]?.boxId)?.materialId);
    return this.render({ items: sheet.items, sheet: d.settings.sheet, material: mat, format, name });
  }

  /** Vorschau eines noch nicht gespeicherten Kartons (für den Editor) */
  preview(body = {}) {
    const spec = {
      style: geo.STYLES[body.style] ? body.style : '0427',
      l: Number(body.l), w: Number(body.w), h: Number(body.h),
      materialId: body.materialId, padG: num(body.padG, 0, 5000, 10),
      engraveFace: ['lid', 'front', 'none'].includes(body.engraveFace) ? body.engraveFace : d.settings.engraveFace,
    };
    const text = body.engraveText || this.fillTemplate(d.settings.template, { buyer: { name: 'Anna Beispiel' }, number: '1234567' });
    const geom = this.geomOf(spec, this.engraveFor(spec, text));
    return { svg: this.svg([{ geom, x: 0, y: 0, rot: 0 }], geom.size, { preview: true }), info: this.info(spec, geom) };
  }

  /** Vorschau eines Bogens als SVG */
  sheetPreview(items, sheet = d.settings.sheet) {
    return this.svg(items, sheet, { preview: true, frame: true });
  }

  // ================================================================ Ausgabeformate

  /** Alle Linien eines Bogens in Bogen-Koordinaten (mm, y nach oben) */
  flatten(items) {
    const out = { cut: [], crease: [], engrave: [] };
    for (const it of items) {
      const { geom, x, y, rot } = it;
      const tr = rot === 90 ? ([px, py]) => [x + geom.size.h - py, y + px] : ([px, py]) => [x + px, y + py];
      for (const k of ['cut', 'crease', 'engrave']) for (const p of geom[k]) out[k].push(p.map(tr));
    }
    return out;
  }

  render({ items, sheet, material, format, name }) {
    if (format === 'svg') return { buf: Buffer.from(this.svg(items, sheet), 'utf8'), name: `${name}.svg`, type: 'image/svg+xml' };
    if (format === 'dxf') return { buf: Buffer.from(this.dxf(items), 'utf8'), name: `${name}.dxf`, type: 'application/dxf' };
    return { buf: Buffer.from(this.lbrn2(items, sheet, material), 'utf8'), name: `${name}.lbrn2`, type: 'application/xml' };
  }

  svg(items, sheet, { preview = false, frame = false } = {}) {
    const f = this.flatten(items);
    const H = sheet.h;
    const P = (p) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${(+x).toFixed(2)} ${(H - y).toFixed(2)}`).join('');
    const sw = preview ? 0.6 : 0.1;
    const cut = f.cut.map((p) => `${P(p)}Z`).join('');
    const crease = f.crease.map(P).join('');
    const engr = f.engrave.map((p) => `${P(p)}Z`).join('');
    const fill = preview ? `<path d="${cut}" fill="#c8a06e" fill-opacity=".35" fill-rule="evenodd" stroke="none"/>` : '';
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.w}mm" height="${sheet.h}mm" viewBox="0 0 ${sheet.w} ${sheet.h}">
${frame ? `<rect x="0" y="0" width="${sheet.w}" height="${sheet.h}" fill="none" stroke="#888" stroke-width="1" stroke-dasharray="6 4"/>` : ''}${fill}
<g id="C00_Gravur"><path d="${engr}" fill="#000000" stroke="none"/></g>
<g id="C01_Rillen"><path d="${crease}" fill="none" stroke="#0000FF" stroke-width="${sw}"/></g>
<g id="C02_Schneiden"><path d="${cut}" fill="none" stroke="#FF0000" stroke-width="${sw}"/></g>
</svg>
`;
  }

  dxf(items) {
    const f = this.flatten(items);
    const out = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', String(LAYERS.length)];
    for (const l of LAYERS) out.push('0', 'LAYER', '2', l.dxf, '70', '0', '62', String(l.aci), '6', 'CONTINUOUS');
    out.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
    const poly = (p, layer, closed) => {
      out.push('0', 'POLYLINE', '8', layer.dxf, '62', String(layer.aci), '66', '1', '10', '0', '20', '0', '30', '0', '70', closed ? '1' : '0');
      for (const [x, y] of p) out.push('0', 'VERTEX', '8', layer.dxf, '10', x.toFixed(3), '20', y.toFixed(3), '30', '0');
      out.push('0', 'SEQEND', '8', layer.dxf);
    };
    const [E, C, X] = LAYERS;
    for (const p of f.engrave) poly(p, E, true);
    for (const [a, b] of f.crease) out.push('0', 'LINE', '8', C.dxf, '62', String(C.aci), '10', a[0].toFixed(3), '20', a[1].toFixed(3), '30', '0', '11', b[0].toFixed(3), '21', b[1].toFixed(3), '31', '0');
    for (const p of f.cut) poly(p, X, true);
    out.push('0', 'ENDSEC', '0', 'EOF');
    return `${out.join('\n')}\n`;
  }

  /** LightBurn-Projekt: Ebenen mit Geschwindigkeit (mm/s in der Datei), Leistung, Durchgängen */
  lbrn2(items, sheet, m) {
    const f = this.flatten(items);
    const L = m.laser || DEFAULT_MATERIALS[0].laser;
    const v = (x) => (+x).toFixed(3).replace(/\.?0+$/, '');
    const setting = (l, type, s, extra = '') => `    <CutSetting type="${type}">
        <index Value="${l.index}"/>
        <name Value="${l.name}"/>
        <minPower Value="${v(s.power)}"/>
        <maxPower Value="${v(s.power)}"/>
        <maxPower2 Value="${v(s.power)}"/>
        <speed Value="${v(s.speed / 60)}"/>
        <numPasses Value="${s.passes || 1}"/>
        <priority Value="${l.index}"/>${extra}
    </CutSetting>`;
    const shape = (p, idx, closed) => {
      const verts = p.map(([x, y]) => `V${v(x)} ${v(y)}c0x1c1x1`).join('');
      const prims = [];
      for (let i = 0; i < p.length - 1; i++) prims.push(`L${i} ${i + 1}`);
      if (closed) prims.push(`L${p.length - 1} 0`);
      return `    <Shape Type="Path" CutIndex="${idx}">
        <XForm>1 0 0 1 0 0</XForm>
        <VertList>${verts}</VertList>
        <PrimList>${prims.join('')}</PrimList>
    </Shape>`;
    };
    const [E, C, X] = LAYERS;
    const body = [
      setting(E, 'Scan', L.engrave, `\n        <interval Value="${v(L.engrave.interval || 0.1)}"/>\n        <bidir Value="1"/>`),
      setting(C, 'Cut', L.crease),
      setting(X, 'Cut', L.cut),
      ...f.engrave.map((p) => shape(p, E.index, true)),
      ...f.crease.map((p) => shape(p, C.index, false)),
      ...f.cut.map((p) => shape(p, X.index, true)),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>
<LightBurnProject AppVersion="1.7.00" FormatVersion="1" MaterialHeight="${v(m.thickness || 3)}" MirrorX="False" MirrorY="True">
    <Notes ShowOnLoad="0" Notes="PrintDock Versandkarton – ${String(m.name || '').replace(/[<>&"]/g, '')}: erst Gravur (C00), dann Rillen (C01), zuletzt Schneiden (C02). Werte vor dem ersten Lauf mit einem Materialtest prüfen."/>
${body.join('\n')}
</LightBurnProject>
`;
  }
}

module.exports = { Boxes, LAYERS, DEFAULT_MATERIALS };

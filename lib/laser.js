// Laser: Materialtest und Rippenlampe (LightBurn, SVG, DXF).
//
//   Materialien   dieselbe Liste wie bei den Versandkartons (boxes.js) – getestete Werte gelten überall
//   Testraster    5 × 5 Felder, Tempo nach rechts, Leistung nach oben; das beste Feld wird als Wert gespeichert
//   Steckprobe    fünf Schlitze um die erwartete Breite → passende Schnittbreite
//   Lampe         Rippen und Ringe aus public/laser-geo.js (dieselbe Rechnung wie die Vorschau im Browser)

const { store } = require('./store');
const geo = require('../public/laser-geo');
const { textPolys } = require('./boxgeo');

const db = store('laser.json', {});
const d = db.data;
d.lamp = geo.design(d.lamp || {});
const httpError = (status, message) => Object.assign(new Error(message), { status });
const safe = (s) => String(s).replace(/[^\wäöüÄÖÜß-]+/g, '_');
const xml = (s) => String(s).replace(/[<>&"]/g, '');
const v = (x) => (+x).toFixed(3).replace(/\.?0+$/, '');

const PROBLEMS = {
  thin: (p) => `Bei ${p.z} mm Höhe wird die Lampe zu schmal für diese Rippentiefe`,
  crowded: (p) => `Ring ${p.n} hat für so viele Rippen zu wenig Platz`,
  socket: () => 'Das Loch für die Fassung ist für diese Form zu groß',
  rings: () => 'Die Ringe liegen zu dicht übereinander',
  ribSize: () => 'Die Rippen sind zu groß für den Bogen',
  ringSize: () => 'Die Ringe sind zu groß für den Bogen',
};

class Laser {
  constructor(ctx) {
    this.ctx = ctx;
    this.boxes = ctx.boxes;
  }

  save() {
    db.save();
    this.ctx.broadcast?.('laser', null);
  }

  settings() {
    const s = this.boxes.settingsView();
    return { sheet: s.sheet, margin: s.margin, gap: s.gap };
  }

  materials() {
    return this.boxes.materialList();
  }

  must(id) {
    const m = this.materials().find((x) => x.id === id);
    if (!m) throw httpError(404, 'Material nicht gefunden');
    return m;
  }

  lampMaterials() {
    const all = this.materials();
    const get = (id) => all.find((m) => m.id === id) || all.find((m) => m.id === 'birke3') || all[0];
    return { rib: get(d.ribMaterial), ring: get(d.ringMaterial) };
  }

  view() {
    const m = this.lampMaterials();
    return { materials: this.materials(), settings: this.settings(), lamp: d.lamp, ribMaterial: m.rib.id, ringMaterial: m.ring.id };
  }

  saveLamp(body = {}) {
    d.lamp = geo.design(body.lamp || d.lamp);
    for (const k of ['ribMaterial', 'ringMaterial']) if (body[k] !== undefined) d[k] = this.must(body[k]).id;
    this.save();
    return this.view();
  }

  // ================================================================ Material

  saveMaterial(id, body = {}) {
    this.boxes.saveMaterial(id, body);
    this.ctx.broadcast?.('laser', null);
    return this.view();
  }

  removeMaterial(id) {
    this.boxes.removeMaterial(id);
    this.ctx.broadcast?.('laser', null);
    return this.view();
  }

  /** Material ändern, ohne die übrigen Felder anzufassen */
  patch(id, fn) {
    const m = this.must(id); // view() liefert die gespeicherten Objekte selbst
    fn(m);
    this.boxes.save();
    this.ctx.broadcast?.('laser', null);
    return this.view();
  }

  newTest(id, body = {}) {
    const kind = body.kind === 'engrave' ? 'engrave' : 'cut';
    return this.patch(id, (m) => {
      const base = m.tests?.[kind];
      const pick = body.fine && base?.picked ? { speed: base.speeds[base.picked[0]], power: base.powers[base.picked[1]] } : m.laser[kind];
      m.tests = { ...(m.tests || {}), [kind]: { ...geo.testValues(kind, pick.speed, pick.power, Boolean(body.fine && base?.picked)), passes: m.laser[kind].passes || 1, picked: null } };
    });
  }

  pick(id, body = {}) {
    const kind = body.kind === 'engrave' ? 'engrave' : 'cut';
    return this.patch(id, (m) => {
      const test = m.tests?.[kind];
      const i = Number(body.speed);
      const j = Number(body.power);
      if (!test || !(i >= 0 && i < test.speeds.length) || !(j >= 0 && j < test.powers.length)) throw httpError(400, 'Dieses Feld gibt es nicht');
      test.picked = [i, j];
      m.laser = { ...m.laser, [kind]: { ...m.laser[kind], speed: test.speeds[i], power: test.powers[j] } };
      m.tested = { ...(m.tested || {}), [kind]: new Date().toISOString() };
    });
  }

  pickFit(id, body = {}) {
    return this.patch(id, (m) => {
      const n = Number(body.n);
      const t = d.fit?.[id] || geo.fitTest(m); // die Breiten der heruntergeladenen Probe
      const width = t.widths[n - 1];
      if (!width) throw httpError(400, 'Schlitz 1 bis 5 wählen');
      m.kerf = Math.round(Math.max(0, Math.min(1, m.thickness - width)) * 100) / 100;
      delete d.fit?.[id];
      db.save();
    });
  }

  // ================================================================ Dateien

  testFile(id, format) {
    let m = this.must(id);
    const kind = format.endsWith('-engrave') ? 'engrave' : 'cut';
    if (!m.tests?.[kind]) {
      this.newTest(id, { kind });
      m = this.must(id);
    }
    const t = m.tests[kind];
    const S = 14;
    const G = 6;
    const X = 18;
    const Y = 14;
    const layers = [{ index: 0, name: 'C00', type: 'Scan', ...m.laser.engrave }];
    const shapes = [];
    const label = (text, cx, cy, size) => {
      for (const p of textPolys(text, { x0: cx - 30, x1: cx + 30, y0: cy - 8, y1: cy + 8, rot: 0 }, size)) shapes.push({ layer: 0, pts: p, closed: true });
    };
    const n = geo.TEST_N;
    t.powers.forEach((power, j) => {
      label(`${power} %`, X - 9, Y + j * (S + G) + S / 2, 3);
      t.speeds.forEach((speed, i) => {
        const index = 1 + j * n + i;
        layers.push({ index, name: `C${String(index).padStart(2, '0')}`, type: kind === 'cut' ? 'Cut' : 'Scan', speed, power, passes: t.passes, interval: m.laser.engrave.interval });
        const x = X + i * (S + G);
        const y = Y + j * (S + G);
        shapes.push({ layer: index, pts: [[x, y], [x + S, y], [x + S, y + S], [x, y + S]], closed: true });
      });
    });
    t.speeds.forEach((speed, i) => label(String(speed), X + i * (S + G) + S / 2, Y - 6, 3));
    const sheet = { w: X + n * (S + G) + 2, h: Y + n * (S + G) + 8 };
    label(`${m.name} · mm/min`, sheet.w / 2, sheet.h - 5, 3.2);
    return this.render(format.split('-')[0], { sheet, layers, shapes, name: `Testraster_${safe(m.name)}_${kind === 'cut' ? 'Schnitt' : 'Gravur'}`, note: `${m.name}: erst die Beschriftung (C00), dann die 25 Felder. Jedes Feld hat eine eigene Ebene mit seinen Werten.` });
  }

  fitFile(id, format) {
    const m = this.must(id);
    const t = geo.fitTest(m);
    d.fit = { ...(d.fit || {}), [id]: { widths: t.widths } };
    db.save();
    const layers = [{ index: 1, name: 'C01', type: 'Cut', ...m.laser.crease }, { index: 2, name: 'C02', type: 'Cut', ...m.laser.cut }];
    const off = (p) => p.map(([x, y]) => [x + 5, y + 5]);
    const shapes = [...t.mark.map((p) => ({ layer: 1, pts: off(p), closed: false })), ...t.cut.map((p) => ({ layer: 2, pts: off(p), closed: true }))];
    return this.render(format, { sheet: { w: t.w + 10, h: t.h + 10 }, layers, shapes, name: `Steckprobe_${safe(m.name)}`, note: `${m.name}: Steckprobe. Ein Reststück in die Schlitze stecken und die Nummer merken, die fest, aber ohne Gewalt passt.` });
  }

  lamp() {
    const m = this.lampMaterials();
    return { m, r: geo.lamp(d.lamp, m.rib, m.ring, this.settings()) };
  }

  lampFile({ sheet = 1, format = 'lbrn2' } = {}) {
    const { m, r } = this.lamp();
    if (r.issues.length) throw httpError(409, PROBLEMS[r.issues[0].code](r.issues[0]));
    const n = Math.round(Number(sheet));
    const sh = r.sheets[n - 1];
    if (!sh) throw httpError(404, 'Diesen Bogen gibt es nicht');
    const mat = sh.kind === 'ribs' ? m.rib : m.ring;
    const layers = [{ index: 1, name: 'C01', type: 'Cut', ...mat.laser.crease }, { index: 2, name: 'C02', type: 'Cut', ...mat.laser.cut }];
    // innen vor außen: kleine Konturen zuerst, sonst verrutscht, was schon frei liegt
    const area = (p) => { const xs = p.map((q) => q[0]); const ys = p.map((q) => q[1]); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); };
    const shapes = [
      ...sh.mark.map((p) => ({ layer: 1, pts: p, closed: false })),
      ...[...sh.cut].sort((a, b) => area(a) - area(b)).map((p) => ({ layer: 2, pts: p, closed: true })),
    ];
    const what = sh.kind === 'ribs' ? 'Rippen' : 'Ringe';
    return this.render(format, { sheet: this.settings().sheet, layers, shapes, name: `Lampe_Bogen${n}_von_${r.sheets.length}_${what}`, note: `${mat.name}: ${sh.count} ${what}.${sh.kind === 'rings' ? ' Ring 1 ist unten und trägt die Fassung.' : ''}` });
  }

  render(format, { sheet, layers, shapes, name, note }) {
    if (format === 'svg') return { buf: Buffer.from(svg(sheet, layers, shapes)), name: `${name}.svg`, type: 'image/svg+xml' };
    if (format === 'dxf') return { buf: Buffer.from(dxf(layers, shapes)), name: `${name}.dxf`, type: 'application/dxf' };
    return { buf: Buffer.from(lbrn2(layers, shapes, note)), name: `${name}.lbrn2`, type: 'application/xml' };
  }
}

// ================================================================ Ausgabeformate

const hue = (l) => (l.type === 'Scan' ? '#000000' : l.index === 1 ? '#0000FF' : '#FF0000');

function svg(sheet, layers, shapes) {
  const path = (s) => s.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${(sheet.h - y).toFixed(2)}`).join('') + (s.closed ? 'Z' : '');
  const groups = layers.map((l) => {
    const list = shapes.filter((s) => s.layer === l.index);
    if (!list.length) return '';
    const style = l.type === 'Scan' ? `fill="${hue(l)}" fill-rule="evenodd" stroke="none"` : `fill="none" stroke="${hue(l)}" stroke-width="0.1"`;
    return `<g id="${l.name}" data-speed="${l.speed}" data-power="${l.power}"><path ${style} d="${list.map(path).join('')}"/></g>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.w}mm" height="${sheet.h}mm" viewBox="0 0 ${sheet.w} ${sheet.h}">\n${groups}\n</svg>\n`;
}

function dxf(layers, shapes) {
  const names = new Map(layers.map((l) => [l.index, l.name]));
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  for (const s of shapes) {
    const layer = names.get(s.layer);
    out.push('0', 'POLYLINE', '8', layer, '66', '1', '10', '0', '20', '0', '30', '0', '70', s.closed ? '1' : '0');
    for (const [x, y] of s.pts) out.push('0', 'VERTEX', '8', layer, '10', x.toFixed(3), '20', y.toFixed(3), '30', '0');
    out.push('0', 'SEQEND', '8', layer);
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return `${out.join('\n')}\n`;
}

/** LightBurn-Projekt wie bei den Versandkartons: Tempo in mm/s, eine Ebene je Einstellung */
function lbrn2(layers, shapes, note) {
  const used = new Set(shapes.map((s) => s.layer));
  const setting = (l) => `    <CutSetting type="${l.type}">
        <index Value="${l.index}"/>
        <name Value="${l.name}"/>
        <minPower Value="${v(l.power)}"/>
        <maxPower Value="${v(l.power)}"/>
        <maxPower2 Value="${v(l.power)}"/>
        <speed Value="${v(l.speed / 60)}"/>
        <numPasses Value="${l.passes || 1}"/>
        <priority Value="${l.index}"/>${l.type === 'Scan' ? `\n        <interval Value="${v(l.interval || 0.1)}"/>\n        <bidir Value="1"/>` : ''}
    </CutSetting>`;
  const shape = (s) => {
    const prims = [];
    for (let i = 0; i < s.pts.length - 1; i++) prims.push(`L${i} ${i + 1}`);
    if (s.closed) prims.push(`L${s.pts.length - 1} 0`);
    return `    <Shape Type="Path" CutIndex="${s.layer}">
        <XForm>1 0 0 1 0 0</XForm>
        <VertList>${s.pts.map(([x, y]) => `V${v(x)} ${v(y)}c0x1c1x1`).join('')}</VertList>
        <PrimList>${prims.join('')}</PrimList>
    </Shape>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<LightBurnProject AppVersion="1.7.00" FormatVersion="1" MirrorX="False" MirrorY="True">
    <Notes ShowOnLoad="0" Notes="PrintDock – ${xml(note)}"/>
${[...layers.filter((l) => used.has(l.index)).map(setting), ...shapes.map(shape)].join('\n')}
</LightBurnProject>
`;
}

module.exports = { Laser };

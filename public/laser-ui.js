/* PrintDock – Laser: Rippenlampe mit frei ziehbarem Profil und Materialtest.
   Die Geometrie kommt aus laser-geo.js (dieselbe wie in der Schnittdatei), die 3D-Ansicht aus vendor/three.min.js,
   die erst geladen wird, wenn die Lampe zum ersten Mal offen ist. */

NAV_ICON.laser = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v8M9 3h6M7 21h10"/><path d="m12 14 0 3M8 15l2 2M16 15l-2 2M7 19h2M15 19h2"/></svg>';
NAV_ALL.splice(NAV_ALL.findIndex((g) => g.g === 'set'), 0, { g: 'laser', l: 'Laser', icon: 'laser', v: [['llamp', 'Lampe', 'laser'], ['lmaterial', 'Laser-Material', 'laser']] });

if (typeof MODULE_INFO !== 'undefined' && !MODULE_INFO.some((m) => m[0] === 'laser')) {
  MODULE_INFO.splice(MODULE_INFO.findIndex((m) => m[0] === 'demo'), 0, ['laser', 'Laser', 'Materialtest mit Testraster und Steckprobe, dazu eine gesteckte Rippenlampe mit frei ziehbarem Profil – als LightBurn-Projekt, SVG oder DXF.']);
  MODULE_GROUPS.find((g) => g[0] === 'Produktion')?.[1].push('laser');
}

Object.assign(S, { laser: null, lzMat: null, lzKind: 'cut', lzView: 'on', lzFine: false });

loaders.laser = async () => { if (on('laser') && S.laser) S.laser = await api('laser'); };

const lzNum = (v, digits = 0) => Number(v).toLocaleString(LOC, { maximumFractionDigits: digits });
const lzGeo = window.PD_LASER;

function lzLoad(title) {
  if (S.laser) return null;
  if (!S.lzLoading) {
    S.lzLoading = true;
    api('laser').then((r) => { S.laser = r; render(); }).catch((err) => toast(err.message, true)).finally(() => { S.lzLoading = false; });
  }
  return `<h2 class="lz-h">${title}</h2><div class="empty">${t('Lade …')}</div>`;
}

const lzMatById = (id) => S.laser.materials.find((m) => m.id === id) || S.laser.materials[0];
const lzSwatch = (m) => `<span class="lz-sw" style="background:${esc(m.color || '#b9925f')}"></span>`;
const lzMatOpts = (cur) => S.laser.materials.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.name)}</option>`).join('');

// ================================================================ Lampe: Seite

const LZ_SLIDERS = [
  ['height', 'Höhe', 150, 500, 5, 'mm'],
  ['ribs', 'Rippen', 10, 48, 1, ''],
  ['rings', 'Ringe', 3, 8, 1, ''],
  ['depth', 'Rippentiefe', 20, 50, 1, 'mm'],
  ['socket', 'Loch für die Fassung', 10, 60, 1, 'mm'],
];

function lzCalc() {
  const L = S.laser;
  return lzGeo.lamp(L.lamp, lzMatById(L.ribMaterial), lzMatById(L.ringMaterial), L.settings);
}

const LZ_PROBLEM = {
  thin: (p) => t('Bei {z} mm Höhe wird die Lampe zu schmal für diese Rippentiefe.', { z: p.z }),
  crowded: (p) => t('Ring {n} hat für so viele Rippen zu wenig Platz. Weniger Rippen oder mehr Bauch.', { n: p.n }),
  socket: () => t('Das Loch für die Fassung ist für diese Form zu groß.'),
  rings: () => t('Die Ringe liegen zu dicht übereinander.'),
  ribSize: () => t('Die Rippen sind zu groß für den Bogen.'),
  ringSize: () => t('Die Ringe sind zu groß für den Bogen.'),
};

function lzSheetSvg(sh, settings) {
  const { w, h } = settings.sheet;
  const d = (p, closed) => `M${p.map(([x, y]) => `${x.toFixed(1)} ${(h - y).toFixed(1)}`).join('L')}${closed ? 'Z' : ''}`;
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><rect width="${w}" height="${h}" class="lz-board"/><path class="lz-cut" d="${sh.cut.map((p) => d(p, true)).join('')}"/><path class="lz-mark" d="${sh.mark.map((p) => d(p, false)).join('')}"/></svg>`;
}

function lzResultHtml(r) {
  const L = S.laser;
  if (r.issues.length) {
    return `<div class="lz-box lz-bad"><b>▲ ${t('So lässt sie sich nicht bauen')}</b>${r.issues.map((p) => `<p>${esc(LZ_PROBLEM[p.code](p))}</p>`).join('')}</div>`;
  }
  return `<div class="lz-box"><h3>${t('Ergebnis')}</h3>
    <dl class="lz-kv">
      <dt>${t('Maße')}</dt><dd>${r.diameter} × ${r.design.height} mm</dd>
      <dt>${t('Teile')}</dt><dd>${r.parts}</dd>
      <dt>${t('Bögen {w} × {h}', { w: L.settings.sheet.w, h: L.settings.sheet.h })}</dt><dd>${r.sheets.length}</dd>
      <dt>${t('Schnittweg')}</dt><dd>${lzNum(r.cutM, 1)} m</dd>
      <dt>${t('Reine Schnittzeit')}</dt><dd>${lzNum(Math.ceil(r.minutes))} min</dd>
    </dl></div>
  <button class="b b-go lz-wide" data-lz="all">${t('LightBurn-Dateien laden')}</button>
  <a class="b lz-wide" href="api/laser/materials/${esc(L.ribMaterial)}/fit?format=lbrn2" download>${t('Erst Steckprobe schneiden')}</a>
  <p class="meta">${t('Nur mit LED-Leuchtmittel verwenden: Im Holz staut sich Wärme.')}</p>`;
}

function lzSheetsHtml(r) {
  return r.sheets.map((sh, i) => `<figure class="lz-sheet">${lzSheetSvg(sh, S.laser.settings)}
    <figcaption><b>${sh.kind === 'ribs' ? t('Bogen {n}: {c} Rippen', { n: i + 1, c: sh.count }) : t('Bogen {n}: {c} Ringe', { n: i + 1, c: sh.count })}</b>
      <span>${['lbrn2', 'svg', 'dxf'].map((f) => `<a href="api/laser/lamp/file?sheet=${i + 1}&format=${f}" data-lz-file download>${f === 'lbrn2' ? 'LightBurn' : f.toUpperCase()}</a>`).join(' ')}</span></figcaption></figure>`).join('');
}

/** Seitenansicht zum Ziehen: rechts die Kurve mit Punkten, links ihr Spiegelbild */
const LZP = { w: 280, h: 300, rmax: 200, pad: 14 };
const lzPX = (r) => LZP.w / 2 + (r / LZP.rmax) * (LZP.w / 2 - LZP.pad);
const lzPY = (u) => LZP.h - LZP.pad - u * (LZP.h - 2 * LZP.pad);

function lzProfileInner(d) {
  const side = (sign, off) => Array.from({ length: 81 }, (_, i) => { const u = i / 80; return `${lzPX(sign * (lzGeo.radius(d, u * d.height) - off)).toFixed(1)},${lzPY(u).toFixed(1)}`; });
  const rings = lzGeo.ringSpecs(d).map((r) => `<line x1="${lzPX(-r.b)}" x2="${lzPX(r.b)}" y1="${lzPY(r.z / d.height)}" y2="${lzPY(r.z / d.height)}"/>`).join('');
  return `<polygon class="lz-shape" points="${[...side(1, 0), ...side(-1, 0).reverse()].join(' ')}"/>
    <g class="lz-rings">${rings}</g>
    <polyline class="lz-inner" points="${side(1, d.depth).join(' ')}"/><polyline class="lz-inner" points="${side(-1, d.depth).join(' ')}"/>
    <polyline class="lz-curve" points="${side(1, 0).join(' ')}"/>
    ${d.pts.map((p, i) => `<circle class="lz-pt" data-i="${i}" cx="${lzPX(p[1])}" cy="${lzPY(p[0])}" r="7" tabindex="0" role="slider" aria-label="${esc(t('Punkt {n}', { n: i + 1 }))}" aria-valuenow="${p[1]}"/>`).join('')}`;
}

function vLamp() {
  const w = lzLoad(t('Rippenlampe'));
  if (w) return w;
  const L = S.laser;
  const d = L.lamp;
  const r = lzCalc();
  const views = [['on', 'Leuchtet'], ['day', 'Bei Tag'], ['apart', 'Zerlegt']];
  return `<h2 class="lz-h">${t('Rippenlampe')}</h2>
  <div class="lz-grid">
    <div class="lz-main">
      <div class="lz-view ${S.lzView === 'on' ? 'lit' : ''}" data-keep="lz3d"></div>
      <div class="lz-seg" role="group" aria-label="${esc(t('Ansicht'))}">${views.map(([v, l]) => `<button data-lz-view="${v}" aria-pressed="${S.lzView === v}">${t(l)}</button>`).join('')}</div>
      <div class="lz-sheets" data-lz-sheets>${lzSheetsHtml(r)}</div>
    </div>
    <div class="lz-side">
      <div class="lz-box"><h3>${t('Form')}</h3>
        <div class="lz-presets">${Object.entries(lzGeo.PRESETS).map(([k, p]) => `<button class="b b-sm" data-lz-preset="${k}">${t(p.label)}</button>`).join('')}</div>
        <svg class="lz-profile" viewBox="0 0 ${LZP.w} ${LZP.h}" data-lz-profile>${lzProfileInner(d)}</svg>
        <p class="meta">${t('Punkte ziehen. Doppeltipp auf die Kurve setzt einen neuen Punkt, auf einen Punkt entfernt ihn.')}</p>
        ${LZ_SLIDERS.map(([k, label, min, max, step, unit]) => `<label class="lz-sl"><span>${t(label)}<output data-lz-out="${k}">${d[k]} ${unit}</output></span><input type="range" data-lz-slide="${k}" min="${min}" max="${max}" step="${step}" value="${d[k]}"></label>`).join('')}
        <label class="lz-sl"><span>${t('Rippen aus')}</span><select class="in" data-lz-mat="ribMaterial">${lzMatOpts(L.ribMaterial)}</select></label>
        <label class="lz-sl"><span>${t('Ringe aus')}</span><select class="in" data-lz-mat="ringMaterial">${lzMatOpts(L.ringMaterial)}</select></label>
      </div>
      <div class="lz-result" data-lz-result>${lzResultHtml(r)}</div>
    </div>
  </div>`;
}

/** Nach einer Änderung nur die abhängigen Teile neu zeichnen – Regler und Ziehpunkt bleiben stehen */
function lzUpdate({ save = true } = {}) {
  const L = S.laser;
  L.lamp = lzGeo.design(L.lamp);
  const d = L.lamp;
  const r = lzCalc();
  const set = (sel, html) => { const el = document.querySelector(sel); if (el) el.innerHTML = html; };
  set('[data-lz-profile]', lzProfileInner(d));
  set('[data-lz-result]', lzResultHtml(r));
  set('[data-lz-sheets]', lzSheetsHtml(r));
  for (const [k, , , , , unit] of LZ_SLIDERS) set(`[data-lz-out="${k}"]`, `${d[k]} ${unit}`);
  lzDraw3d();
  if (save) lzSave();
}

let lzSaveTimer = null;
let lzPending = null;
function lzSave() {
  clearTimeout(lzSaveTimer);
  lzSaveTimer = setTimeout(lzFlush, 500);
}
/** Vor einem Download muss der Server die angezeigte Form kennen */
function lzFlush() {
  if (lzSaveTimer) {
    clearTimeout(lzSaveTimer);
    lzSaveTimer = null;
    const L = S.laser;
    lzPending = api('laser/lamp', { method: 'PUT', body: { lamp: L.lamp, ribMaterial: L.ribMaterial, ringMaterial: L.ringMaterial } }).catch((err) => toast(err.message, true));
  }
  return lzPending || Promise.resolve();
}

function lzDownload(href) {
  const a = document.createElement('a');
  a.href = href;
  a.download = '';
  document.body.append(a);
  a.click();
  a.remove();
}

// ================================================================ Lampe: 3D

let lz3 = null; // { node, renderer, scene, camera, group, … }
let lzThree = null;
function lzLoadThree() {
  lzThree ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const v = typeof UI_VERSION === 'string' ? `?v=${UI_VERSION}` : '';
    s.src = `vendor/three.min.js${v}`;
    s.onload = () => resolve(window.THREE);
    s.onerror = () => { lzThree = null; reject(new Error(t('3D-Ansicht konnte nicht geladen werden'))); };
    document.head.append(s);
  });
  return lzThree;
}

function lzWood(T, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = color;
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = '#4a2c12';
  for (let i = 0; i < 130; i++) {
    g.globalAlpha = 0.03 + r() * 0.12;
    g.lineWidth = 0.6 + r() * 3;
    const x = r() * 512;
    const a = 3 + r() * 11;
    const p = r() * 9;
    g.beginPath();
    for (let y = 0; y <= 512; y += 8) g.lineTo(x + Math.sin(y / 85 + p) * a, y);
    g.stroke();
  }
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(1 / 260, 1 / 260);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function lzStage(T) {
  const node = document.createElement('canvas');
  node.className = 'lz-canvas';
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', t('3D-Ansicht der Lampe, zum Drehen ziehen'));
  const renderer = new T.WebGLRenderer({ canvas: node, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(24, 1.3, 10, 8000);
  const sun = new T.DirectionalLight('#fff3e2', 1.7);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -500, right: 500, top: 600, bottom: -300, near: 10, far: 2500 });
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0008;
  const sky = new T.HemisphereLight('#ffffff', '#8a6a4c', 1);
  const lamp = new T.PointLight('#ffb45e', 420000, 0, 2);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.bias = -0.002;
  const bulb = new T.Mesh(new T.SphereGeometry(13, 24, 12), new T.MeshBasicMaterial({ color: '#fff0cf' }));
  const floor = new T.Mesh(new T.PlaneGeometry(4000, 4000), new T.MeshStandardMaterial({ color: '#6d5443', roughness: 1 }));
  const shade = new T.Mesh(new T.PlaneGeometry(4000, 4000), new T.ShadowMaterial({ opacity: 0.2 }));
  for (const f of [floor, shade]) { f.rotation.x = -Math.PI / 2; f.position.y = -1; f.receiveShadow = true; }
  scene.add(sun, sky, lamp, bulb, floor, shade);
  const s = { T, node, renderer, scene, camera, sun, sky, lamp, bulb, floor, shade, group: null, turn: 0.15, woods: new Map(), frame: 0 };

  let drag = null;
  node.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, turn: s.turn }; node.setPointerCapture(e.pointerId); });
  node.addEventListener('pointermove', (e) => { if (drag) { s.turn = drag.turn + (e.clientX - drag.x) * 0.008; lzPaint(); } });
  node.addEventListener('pointerup', () => { drag = null; });
  node.addEventListener('pointercancel', () => { drag = null; });
  new ResizeObserver(() => lzPaint()).observe(node);
  return s;
}

function lzMesh(s, shape, material, thickness) {
  const wood = s.woods.get(material.color) || lzWood(s.T, material.color || '#b9925f');
  s.woods.set(material.color, wood);
  const mesh = new s.T.Mesh(new s.T.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }), [
    new s.T.MeshStandardMaterial({ map: wood, roughness: 0.75 }),
    new s.T.MeshStandardMaterial({ color: '#4a2c17', roughness: 0.9 }),
  ]);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function lzBuild() {
  const s = lz3;
  const { T } = s;
  const L = S.laser;
  const d = L.lamp;
  const rib = lzMatById(L.ribMaterial);
  const ring = lzMatById(L.ringMaterial);
  if (s.group) {
    s.scene.remove(s.group);
    s.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.forEach((m) => m.dispose()); } });
  }
  const group = new T.Group();
  const apart = S.lzView === 'apart';
  const V = ([x, y]) => new T.Vector2(x, y);
  const ribShape = new T.Shape(lzGeo.ribPath(d, ring).map(V));
  for (let i = 0; i < d.ribs; i++) {
    const holder = new T.Group();
    const mesh = lzMesh(s, ribShape, rib, rib.thickness);
    mesh.position.set(apart ? 90 : 0, 0, -rib.thickness / 2);
    holder.add(mesh);
    holder.rotation.y = -(i / d.ribs) * Math.PI * 2;
    group.add(holder);
  }
  lzGeo.ringSpecs(d).forEach((r, k) => {
    const p = lzGeo.ringPaths(d, r, rib);
    const shape = new T.Shape(p.outer.map(V));
    shape.holes.push(new T.Path(p.hole.map(V)));
    const mesh = lzMesh(s, shape, ring, ring.thickness);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = r.z + ring.thickness / 2 + (apart ? k * 28 : 0);
    group.add(mesh);
  });
  s.group = group;
  s.scene.add(group);
}

function lzPaint() {
  const s = lz3;
  if (!s || !s.group || !s.node.isConnected || s.frame) return;
  s.frame = requestAnimationFrame(() => {
    s.frame = 0;
    const w = s.node.clientWidth;
    const h = s.node.clientHeight;
    if (!w || !h) return;
    const d = S.laser.lamp;
    const lit = S.lzView === 'on';
    const apart = S.lzView === 'apart';
    s.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    s.renderer.setSize(w, h, false);
    s.camera.aspect = w / h;
    // Abstand so, dass die ganze Lampe in Höhe und Breite hineinpasst
    const tall = d.height + (apart ? d.rings * 28 : 0);
    const wide = 2 * Math.max(...d.pts.map((p) => p[1])) + (apart ? 180 : 0);
    const half = Math.tan((s.camera.fov * Math.PI) / 360);
    const dist = Math.max((tall * 1.4) / (2 * half), (wide * 1.3) / (2 * half * s.camera.aspect));
    s.camera.position.set(0, tall / 2 + dist * 0.3, dist);
    s.camera.lookAt(0, tall * 0.47, 0);
    s.camera.updateProjectionMatrix();
    s.group.rotation.y = s.turn;
    s.lamp.visible = s.bulb.visible = s.floor.visible = lit;
    s.shade.visible = !lit;
    s.lamp.position.set(0, d.height * 0.4, 0);
    s.bulb.position.copy(s.lamp.position);
    s.scene.fog = lit ? new s.T.Fog('#241b16', dist * 1.1, dist * 1.7) : null;
    s.scene.background = lit ? new s.T.Color('#241b16') : null;
    s.sky.color.set(lit ? '#c9b9b0' : '#ffffff');
    s.sky.intensity = lit ? 1 : 1.5;
    s.sun.intensity = lit ? 1.7 : 2.2;
    s.sun.position.set(-520, 420 + d.height, 330);
    s.renderer.render(s.scene, s.camera);
  });
}

async function lzDraw3d() {
  const slot = document.querySelector('[data-keep="lz3d"]');
  if (!slot || !S.laser) return;
  try {
    const T = await lzLoadThree();
    lz3 ||= lzStage(T);
    if (lz3.node.parentNode !== slot) {
      const now = document.querySelector('[data-keep="lz3d"]');
      if (!now) return;
      now.replaceChildren(lz3.node);
    }
    lzBuild();
    lzPaint();
  } catch (err) {
    slot.textContent = err.message || String(err);
  }
}

// ================================================================ Materialtest

function lzGridHtml(m, kind) {
  const test = m.tests?.[kind];
  if (!test) {
    return `<div class="empty"><h3>${t('Noch kein Testraster')}</h3><p>${t('PrintDock legt 25 Felder rund um die bisherigen Werte an. Du laserst sie auf ein Reststück und tippst danach das beste an.')}</p><button class="b b-go" data-lz="test">${t('Testraster anlegen')}</button></div>`;
  }
  const max = test.powers[test.powers.length - 1] / test.speeds[0];
  const rows = test.powers.map((p, j) => ({ p, j })).reverse();
  return `<div class="lz-test" style="background:${esc(m.color || '#b9925f')}">
    ${rows.map(({ p, j }) => `<span class="lz-lab">${p} %</span>${test.speeds.map((v, i) => {
      const e = Math.min(1, p / v / max); // nur ein Anhaltspunkt: mehr Energie, kräftigere Linie
      const sel = test.picked && test.picked[0] === i && test.picked[1] === j;
      const style = kind === 'engrave' ? `background:rgba(70,35,10,${(0.12 + e * 0.75).toFixed(2)})` : `box-shadow:inset 0 0 0 ${(1.5 + e * 5).toFixed(1)}px rgba(60,30,8,${(0.35 + e * 0.6).toFixed(2)})`;
      return `<button class="lz-cell" style="${style}" data-lz-pick="${i},${j}" aria-pressed="${Boolean(sel)}" aria-label="${esc(t('{v} mm/min bei {p} %', { v, p }))}"></button>`;
    }).join('')}`).join('')}
    <span></span>${test.speeds.map((v) => `<span class="lz-lab lz-x">${v}</span>`).join('')}
  </div><p class="meta lz-unit">mm/min</p>`;
}

function vLaserMaterial() {
  const w = lzLoad(t('Laser-Material'));
  if (w) return w;
  const list = S.laser.materials;
  if (!S.lzMat || !list.some((m) => m.id === S.lzMat)) S.lzMat = list.some((m) => m.id === S.laser.ribMaterial) ? S.laser.ribMaterial : list[0].id;
  const m = lzMatById(S.lzMat);
  const kind = S.lzKind;
  const test = m.tests?.[kind];
  const cur = m.laser[kind];
  const tested = (x) => (x.tested?.cut ? t('Schnitt getestet') : x.tested?.engrave ? t('Gravur getestet') : t('Startwerte, noch nicht getestet'));
  const file = (f) => `api/laser/materials/${esc(m.id)}/test?format=${f}${kind === 'engrave' ? '-engrave' : ''}`;
  return `<h2 class="lz-h">${t('Laser-Material')}</h2>
  <div class="lz-matgrid">
    <div class="lz-list">
      ${list.map((x) => `<button class="lz-mat" data-lz-sel="${esc(x.id)}" aria-pressed="${x.id === m.id}">${lzSwatch(x)}<span><b>${esc(x.name)}</b><span class="meta">${tested(x)}</span></span></button>`).join('')}
      <button class="b lz-wide" data-lz="newmat">${t('Material anlegen')}</button>
    </div>
    <div class="lz-box">
      <div class="lz-head"><h3>${test?.picked ? esc(m.name) : t('Welches Feld ist am besten?')}</h3>
        <div class="lz-tabs" role="group">${[['cut', 'Schnitt'], ['engrave', 'Gravur']].map(([k, l]) => `<button data-lz-kind="${k}" aria-pressed="${kind === k}">${t(l)}</button>`).join('')}</div></div>
      <p class="meta">${kind === 'cut' ? t('Tippe auf deinem gelaserten Stück nach: das Feld, das gerade so durchgefallen ist und am wenigsten verbrannt aussieht.') : t('Tippe das Feld an, dessen Ton dir am besten gefällt.')}</p>
      ${lzGridHtml(m, kind)}
    </div>
    <div class="lz-side">
      <div class="lz-box"><h3>${test?.picked ? t('Gespeichert') : t('Bisher eingestellt')}</h3>
        <p class="lz-big">${cur.speed} mm/min<br>${cur.power} %</p>
        ${kind === 'cut' ? `<p class="meta">${cur.passes > 1 ? t('{n} Durchgänge', { n: cur.passes }) : t('1 Durchgang')} · ${t('Schnittbreite {k} mm', { k: lzNum(m.kerf, 2) })}</p>` : ''}
        <p class="meta">${t('Gilt für Lampen und Versandkartons aus diesem Material.')}</p></div>
      ${test ? `<a class="b b-go lz-wide" href="${file('lbrn2')}" download>${t('Testraster laden (LightBurn)')}</a>
        <a class="b lz-wide" href="${file('svg')}" download>SVG</a>
        ${test.picked ? `<button class="b lz-wide" data-lz="fine">${t('Feiner testen rund um dieses Feld')}</button>` : ''}
        <button class="b lz-wide" data-lz="test">${t('Neu um die bisherigen Werte')}</button>` : ''}
      <div class="lz-box"><h3>${t('Steckprobe')}</h3>
        <p class="meta">${t('Fünf Schlitze, ein Reststück: Welcher sitzt fest, aber ohne Gewalt? Daraus ergibt sich die Schnittbreite.')}</p>
        <a class="b lz-wide" href="api/laser/materials/${esc(m.id)}/fit?format=lbrn2" download>${t('Steckprobe laden')}</a>
        <div class="lz-fit">${[1, 2, 3, 4, 5].map((n) => `<button class="b b-sm" data-lz-fit="${n}">${n}</button>`).join('')}</div></div>
      <button class="b lz-wide" data-lz="editmat">${t('Material bearbeiten')}</button>
    </div>
  </div>`;
}

function lzMatDialog(id) {
  const m = id ? lzMatById(id) : { name: '', thickness: 3, color: '#dcb98a', laser: { cut: { speed: 400, power: 100, passes: 1 }, engrave: { speed: 6000, power: 30, interval: 0.1 } }, kerf: 0.12 };
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${id ? t('Material bearbeiten') : t('Neues Material')}</h2>
    <label>${t('Name')}<input name="name" value="${esc(m.name)}" required placeholder="${esc(t('z. B. Nussbaum furniert 3 mm'))}"></label>
    <div class="three">
      <label>${t('Dicke (mm, nachgemessen)')}<input name="thickness" type="number" min="0.3" max="10" step="0.05" value="${m.thickness}"></label>
      <label>${t('Schnittbreite (mm)')}<input name="kerf" type="number" min="0" max="1" step="0.01" value="${m.kerf}"></label>
      <label>${t('Farbe in der Vorschau')}<input name="color" type="color" value="${esc(m.color || '#b9925f')}"></label>
    </div>
    <div class="three">
      <label>${t('Schnitt: mm/min')}<input name="speed" type="number" min="1" value="${m.laser.cut.speed}"></label>
      <label>${t('Schnitt: Leistung (%)')}<input name="power" type="number" min="0" max="100" value="${m.laser.cut.power}"></label>
      <label>${t('Durchgänge')}<input name="passes" type="number" min="1" max="20" value="${m.laser.cut.passes || 1}"></label>
    </div>
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${id ? `<button type="button" class="b b-fault" data-lz-del>${t('Löschen')}</button>` : ''}<span style="flex:1"></span><button type="button" class="b" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`);
  const f = $('form', d);
  d.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-lz-del]')) return;
    try {
      S.laser = await api(`laser/materials/${id}`, { method: 'DELETE' });
      d.close();
      render();
    } catch (err) { formError(d, err.message); }
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { name: f.name.value.trim(), thickness: Number(f.thickness.value), kerf: Number(f.kerf.value), color: f.color.value, laser: { cut: { speed: Number(f.speed.value), power: Number(f.power.value), passes: Number(f.passes.value) } } };
    try {
      const before = new Set(S.laser.materials.map((x) => x.id));
      S.laser = await api(id ? `laser/materials/${id}` : 'laser/materials', { method: id ? 'PUT' : 'POST', body });
      S.lzMat = id || S.laser.materials.find((x) => !before.has(x.id))?.id || S.lzMat;
      S.boxes = null; // Kartonseite holt die Liste neu
      d.close();
      toast(t('Gespeichert'));
      render();
    } catch (err) { formError(d, err.message); }
  });
}

async function lzAsk(path, body, ok) {
  const r = await run(() => api(path, { method: 'POST', body }), ok);
  if (r) { S.laser = r; S.boxes = null; render(); }
}

// ================================================================ Ereignisse

VIEW_FN.llamp = vLamp;
VIEW_FN.lmaterial = vLaserMaterial;

{
  const base = render;
  render = function () {
    base();
    // 3D-Fläche einsetzen, sobald die Lampe (neu) angezeigt wird; das Bild bleibt bei Live-Updates stehen
    if (S.view === 'llamp' && S.laser) {
      const slot = document.querySelector('[data-keep="lz3d"]');
      if (slot && !slot.firstChild) lzDraw3d();
    }
  };
}

document.addEventListener('click', async (e) => {
  const file = e.target.closest('[data-lz-file]');
  if (file && lzSaveTimer) {
    e.preventDefault();
    await lzFlush();
    return lzDownload(file.getAttribute('href'));
  }
  const el = e.target.closest('[data-lz],[data-lz-view],[data-lz-preset],[data-lz-sel],[data-lz-kind],[data-lz-pick],[data-lz-fit]');
  if (!el) return;
  const ds = el.dataset;
  if (ds.lzView) { S.lzView = ds.lzView; render(); return lzDraw3d(); }
  if (ds.lzPreset) { S.laser.lamp = { ...S.laser.lamp, pts: lzGeo.PRESETS[ds.lzPreset].pts }; return lzUpdate(); }
  if (ds.lzSel) { S.lzMat = ds.lzSel; return render(); }
  if (ds.lzKind) { S.lzKind = ds.lzKind; return render(); }
  if (ds.lzPick) {
    const [speed, power] = ds.lzPick.split(',').map(Number);
    return lzAsk(`laser/materials/${S.lzMat}/pick`, { kind: S.lzKind, speed, power }, t('Werte gespeichert'));
  }
  if (ds.lzFit) return lzAsk(`laser/materials/${S.lzMat}/fit`, { n: Number(ds.lzFit) }, t('Schnittbreite gespeichert'));
  if (ds.lz === 'test' || ds.lz === 'fine') return lzAsk(`laser/materials/${S.lzMat}/test`, { kind: S.lzKind, fine: ds.lz === 'fine' });
  if (ds.lz === 'newmat') return lzMatDialog(null);
  if (ds.lz === 'editmat') return lzMatDialog(S.lzMat);
  if (ds.lz === 'all') {
    await lzFlush();
    const n = lzCalc().sheets.length;
    for (let i = 1; i <= n; i++) {
      lzDownload(`api/laser/lamp/file?sheet=${i}&format=lbrn2`);
      await new Promise((r) => setTimeout(r, 400));
    }
  }
});

document.addEventListener('input', (e) => {
  const sl = e.target.closest('[data-lz-slide]');
  if (!sl) return;
  S.laser.lamp = { ...S.laser.lamp, [sl.dataset.lzSlide]: Number(sl.value) };
  lzUpdate();
});

document.addEventListener('change', (e) => {
  const sel = e.target.closest('[data-lz-mat]');
  if (!sel) return;
  S.laser[sel.dataset.lzMat] = sel.value;
  sel.blur();
  lzUpdate();
});

// ---------------------------------------------------------------- Profil ziehen

function lzProfilePoint(svg, e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return { r: ((p.x - LZP.w / 2) / (LZP.w / 2 - LZP.pad)) * LZP.rmax, u: (LZP.h - LZP.pad - p.y) / (LZP.h - 2 * LZP.pad) };
}

function lzMovePoint(i, u, r) {
  const pts = S.laser.lamp.pts.map((p) => [...p]);
  const inner = i > 0 && i < pts.length - 1;
  if (inner) pts[i][0] = Math.max(pts[i - 1][0] + 0.04, Math.min(pts[i + 1][0] - 0.04, u));
  pts[i][1] = Math.max(40, Math.min(190, Math.abs(r)));
  S.laser.lamp = { ...S.laser.lamp, pts };
  lzUpdate();
}

let lzDrag = null;
let lzTap = { at: 0, i: -2 };
document.addEventListener('pointerdown', (e) => {
  const svg = e.target.closest('[data-lz-profile]');
  if (!svg) return;
  const i = e.target.classList.contains('lz-pt') ? Number(e.target.dataset.i) : -1;
  const now = Date.now();
  const double = now - lzTap.at < 350 && lzTap.i === i;
  lzTap = { at: double ? 0 : now, i };
  if (double) {
    const pts = S.laser.lamp.pts.map((p) => [...p]);
    if (i > 0 && i < pts.length - 1 && pts.length > 3) pts.splice(i, 1);
    else if (i === -1 && pts.length < 12) {
      const { u } = lzProfilePoint(svg, e);
      const at = pts.findIndex((p) => p[0] > u);
      if (at > 0) pts.splice(at, 0, [u, lzGeo.radius(S.laser.lamp, u * S.laser.lamp.height)]);
    } else return;
    S.laser.lamp = { ...S.laser.lamp, pts };
    return lzUpdate();
  }
  if (i < 0) return;
  e.preventDefault();
  lzDrag = { svg, i };
});
document.addEventListener('pointermove', (e) => {
  if (!lzDrag) return;
  if (!lzDrag.svg.isConnected) { lzDrag = null; return; }
  const { u, r } = lzProfilePoint(lzDrag.svg, e);
  lzMovePoint(lzDrag.i, u, r);
});
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { lzDrag = null; });

document.addEventListener('keydown', (e) => {
  if (!e.target.classList?.contains('lz-pt')) return;
  const step = { ArrowLeft: [0, -3], ArrowRight: [0, 3], ArrowUp: [0.01, 0], ArrowDown: [-0.01, 0] }[e.key];
  if (!step) return;
  e.preventDefault();
  const i = Number(e.target.dataset.i);
  const p = S.laser.lamp.pts[i];
  lzMovePoint(i, p[0] + step[0], p[1] + step[1]);
  document.querySelector(`.lz-pt[data-i="${i}"]`)?.focus();
});

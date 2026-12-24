/* PrintDock – Modelle (OpenSCAD): Code und Customizer im Browser, gerendert vom Server (OpenSCAD 2025, Manifold).
   Liste der Modelle → Editor: Formular aus den Customizer-Kommentaren, 3D-Vorschau zum Drehen, Code, Vorlagen,
   STL herunterladen oder als Druckdatei einem Teil zuordnen (auf Wunsch gleich umslicen). */

NAV_ICON.cube = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>';
{
  const i = NAV_ALL.findIndex((g) => g.g === 'files');
  NAV_ALL.splice(i + 1, 0, { g: 'scad', l: 'Modelle', icon: 'cube', v: [['scad', 'Modelle', 'scad'], ['scadedit', 'Editor', 'scad', null, () => Boolean(S.sc?.id)]] });
  if (typeof MODULE_INFO !== 'undefined') MODULE_INFO.splice(MODULE_INFO.findIndex((m) => m[0] === 'demo'), 0, ['scad', 'Modelle (OpenSCAD)', 'Parametrische Modelle direkt in PrintDock: Customizer als Formular, 3D-Vorschau auch am Handy, Druckdatei mit einem Klick – und personalisierte Teile für Bestellungen.', ['files']]);
}

Object.assign(S, { scadList: null, sc: null });
try { const id = sessionStorage.getItem('pd-scad'); if (id) S.sc = { id }; } catch {}

loaders.scad = async () => {
  if (!on('scad')) return;
  if (S.scadList || S.view === 'scad') S.scadList = await api('scad').catch(() => S.scadList);
};

const scHuman = (n) => String(n).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const scNum = (v, d = 1) => Number(v).toLocaleString(LOC, { maximumFractionDigits: d });
const scSec = (ms) => (ms >= 1000 ? `${scNum(ms / 1000)} s` : `${Math.round(ms)} ms`);

// ================================================================ Liste

function vScad() {
  if (!S.scadList) {
    api('scad').then((r) => { S.scadList = r; render(); }).catch((err) => toast(err.message, true));
    return `<div class="vhead"><h1>${t('Modelle')}</h1></div><div class="empty">${t('Lade …')}</div>`;
  }
  const v = S.scadList;
  const cards = v.models.map((m) => `<article class="card sc-card" data-id="${esc(m.id)}">
      <h3><a href="#scadedit" data-sc-open="${esc(m.id)}">${esc(m.name)}</a></h3>
      ${m.desc ? `<p class="meta">${esc(m.desc)}</p>` : ''}
      <div class="meta">${t('{n} Parameter', { n: m.params })}${m.presets.length ? ` · ${t('Vorlagen: {l}', { l: esc(m.presets.map((p) => p.name).join(', ')) })}` : ''}</div>
      ${m.error ? `<div class="meta warn">⚠ ${esc(m.error)}</div>` : ''}
      <div class="bx-acts" style="margin-top:0.5rem"><button class="b b-sm b-go" data-sc-open="${esc(m.id)}">${t('Öffnen')}</button><a class="b b-sm" href="api/scad/${esc(m.id)}/stl" download>STL</a><a class="b b-sm" href="api/scad/${esc(m.id)}/source" download>.scad</a><span style="flex:1"></span><button class="x del" data-sc-del="${esc(m.id)}" title="${esc(t('Modell löschen'))}">${ICON.trash}</button></div>
    </article>`).join('');
  const libN = v.lib.length;
  const fonts = v.lib.filter((f) => f.font).length;
  return `<div class="vhead"><h1>${t('Modelle')}</h1><div class="vh-act">
      <button class="b b-sm" data-sc-act="lib">${t('Bibliotheken & Schriften')}${libN ? ` (${libN})` : ''}</button>
      <label class="b b-sm">${t('.scad hochladen')}<input type="file" accept=".scad,text/plain" multiple hidden data-sc-upload></label>
      <button class="b b-sm b-go" data-sc-act="new">${ICON.plus}${t('Neues Modell')}</button></div></div>
    <p class="meta" style="margin-top:0">${t('Parametrische Modelle mit OpenSCAD – direkt in PrintDock. Die Kommentare im Code werden zum Formular (wie der Customizer am PC); die Vorschau rechnet PrintDock, das klappt auch am Handy.')}</p>
    ${v.models.length ? `<div class="sc-grid">${cards}</div>` : `<div class="empty"><h3>${t('Noch keine Modelle')}</h3><p>${t('Lade eine .scad-Datei hoch oder fang mit dem Beispiel (Schlüsselanhänger mit Namen) an.')}</p><button class="b b-go" data-sc-act="new">${t('Neues Modell')}</button></div>`}
    <details class="sc-set"><summary>${t('Einstellungen')}</summary>
      <form class="dlg" data-sc-set style="padding:0.75rem 0">
        <div class="two"><label>${t('Rechenkern')}<select name="backend"><option value="manifold" ${v.settings.backend === 'manifold' ? 'selected' : ''}>${t('Manifold (schnell, empfohlen)')}</option><option value="cgal" ${v.settings.backend === 'cgal' ? 'selected' : ''}>${t('CGAL (langsam, wie ältere OpenSCAD-Versionen)')}</option></select></label>
        <label>${t('Zeitlimit je Berechnung (s)')}<input name="timeoutS" type="number" min="10" max="900" value="${v.settings.timeoutS}"></label></div>
        <p class="meta">${t('Schriften: DejaVu Sans ist immer dabei; {n} eigene Schrift(en) in der Bibliothek.', { n: fonts })}</p>
        <div class="dlg-actions" style="justify-content:flex-start"><button class="b b-go">${t('Speichern')}</button></div>
      </form></details>`;
}

function scOpen(id) {
  S.sc = { id };
  try { sessionStorage.setItem('pd-scad', id); } catch {}
  setView('scadedit');
}

// ================================================================ Editor

function vScadEdit() {
  if (!S.sc?.id) return `<div class="empty">${t('Kein Modell gewählt.')} <a href="#scad" data-view="scad">${t('Zur Liste')}</a></div>`;
  return `<div class="sc-app" data-scad-keep="${esc(S.sc.id)}"></div>`;
}

// Live-Updates zeichnen die Seite neu: den Editor dabei nicht anfassen
{
  const base = morphNode;
  morphNode = function (na, nb) {
    if (na.nodeType === 1 && nb.nodeType === 1 && na.dataset?.scadKeep && na.dataset.scadKeep === nb.dataset?.scadKeep) return;
    return base(na, nb);
  };
  const baseRender = render;
  render = function () {
    baseRender();
    if (S.view === 'scadedit') scMount();
  };
}

async function scMount() {
  const root = $('.sc-app');
  if (!root || root.dataset.mounted === S.sc.id) return;
  root.dataset.mounted = S.sc.id;
  root.innerHTML = `<div class="empty">${t('Lade …')}</div>`;
  let m;
  try { m = await api(`scad/${S.sc.id}`); } catch (err) { root.innerHTML = `<div class="empty">${esc(err.message)} <a href="#scad" data-view="scad">${t('Zur Liste')}</a></div>`; return; }
  const sc = S.sc = { id: m.id, model: m, params: m.parameters, values: {}, code: m.code, dirty: false, presetId: '', tab: 'form', mesh: null, info: null, log: m.log || [], busy: false, err: m.error || null };
  root.innerHTML = `
    <div class="sc-top">
      <a class="b b-sm" href="#scad" data-view="scad" title="${esc(t('Zur Liste'))}">←</a>
      <input class="in sc-name" data-sc-name value="${esc(m.name)}" aria-label="${esc(t('Name'))}">
      <span class="sc-dirty" data-sc-dirty hidden>●</span>
      <span style="flex:1"></span>
      <select class="in sc-preset" data-sc-preset aria-label="${esc(t('Vorlage'))}"></select>
      <button class="b b-sm" data-sc-act="savepreset">${t('Als Vorlage …')}</button>
      <button class="b b-sm" data-sc-act="save" title="Strg+S">${t('Speichern')}</button>
      <select class="in sc-q" data-sc-quality title="${esc(t('Vorschau'))}"><option value="fine">${esc(t('Vorschau: fein'))}</option><option value="fast" ${scQuality() === 'fast' ? 'selected' : ''}>${esc(t('Vorschau: schnell'))}</option></select>
      <button class="b b-sm" data-sc-act="stl">${t('STL')}</button>
      <button class="b b-sm b-go" data-sc-act="export">${t('Druckdatei anlegen …')}</button>
      <a class="b b-sm" href="api/scad/${esc(m.id)}/source" download title="${esc(t('.scad herunterladen'))}">.scad</a>
      <button class="x del" data-sc-del="${esc(m.id)}" title="${esc(t('Modell löschen'))}">${ICON.trash}</button>
    </div>
    <div class="sc-main">
      <section class="sc-side">
        <div class="sc-tabs" role="tablist"><button class="chip" data-sc-tab="form" aria-pressed="true">${t('Anpassen')}</button><button class="chip" data-sc-tab="code" aria-pressed="false">${t('Code')}</button></div>
        <div class="sc-pane" data-sc-pane="form"><form class="sc-form" data-sc-form onsubmit="return false"></form></div>
        <div class="sc-pane" data-sc-pane="code" hidden>
          <div class="sc-code"><pre class="sc-gutter" aria-hidden="true"></pre><textarea class="sc-ta" data-sc-code spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea></div>
          <div class="bar-row" style="margin:0.5rem 0 0"><button class="b b-sm b-go" data-sc-act="render" title="Strg+Enter">${t('Rendern')}</button><span class="meta">${t('Strg+Enter rendert, Strg+S speichert. Bibliotheken: use <BOSL2/std.scad>')}</span></div>
        </div>
      </section>
      <section class="sc-viewwrap">
        <div class="sc-view"><canvas data-sc-canvas></canvas><div class="sc-busy" data-sc-busy hidden>${t('Rechne …')}</div><div class="sc-hint" data-sc-hint>${t('Ziehen zum Drehen, Mausrad/zwei Finger zum Zoomen, Doppelklick setzt zurück')}</div></div>
        <div class="sc-stat" data-sc-stat></div>
        <details class="sc-log" data-sc-logbox><summary>${t('Meldungen')} <span data-sc-logn></span></summary><pre data-sc-log></pre></details>
      </section>
    </div>`;
  $('[data-sc-code]', root).value = m.code;
  scGutter();
  scPresets();
  scForm();
  scBindView();
  scRender();
}

function scPresets() {
  const sc = S.sc;
  const sel = $('[data-sc-preset]');
  if (!sel) return;
  sel.innerHTML = `<option value="">${esc(t('Standardwerte'))}</option>${sc.model.presets.map((p) => `<option value="${esc(p.id)}" ${sc.presetId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}`;
}

function scCurrent(p) {
  const v = S.sc.values;
  return p.name in v ? v[p.name] : p.initial;
}

function scField(p) {
  const cur = scCurrent(p);
  const label = esc(p.caption || scHuman(p.name));
  const changed = p.name in S.sc.values && JSON.stringify(S.sc.values[p.name]) !== JSON.stringify(p.initial);
  const reset = `<button type="button" class="x sc-reset" data-sc-reset="${esc(p.name)}" title="${esc(t('Zurück auf {v}', { v: Array.isArray(p.initial) ? p.initial.join(', ') : String(p.initial) }))}" ${changed ? '' : 'hidden'}>↺</button>`;
  const head = `<span class="sc-lab" title="${esc(p.name)}">${label}${reset}</span>`;
  const nm = esc(p.name);
  if (p.options?.length) {
    return `<label class="sc-f">${head}<select class="in" name="${nm}" data-type="${p.type}">${p.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(cur) ? 'selected' : ''}>${esc(o.name ?? o.value)}</option>`).join('')}</select></label>`;
  }
  if (p.type === 'boolean') return `<label class="sc-f sc-chk"><input type="checkbox" name="${nm}" data-type="boolean" ${cur ? 'checked' : ''}> ${head}</label>`;
  if (Array.isArray(p.initial)) {
    const axes = p.initial.length <= 4 ? ['X', 'Y', 'Z', 'W'] : p.initial.map((_, i) => i + 1);
    return `<div class="sc-f">${head}<div class="sc-vec">${p.initial.map((_, i) => `<label><span>${axes[i]}</span><input class="in" type="number" step="any" name="${nm}" data-i="${i}" data-type="vector" value="${esc(cur?.[i] ?? '')}"></label>`).join('')}</div></div>`;
  }
  if (p.type === 'number') {
    const range = p.min != null && p.max != null;
    const step = p.step ?? (Number.isInteger(p.initial) ? 1 : 'any');
    return `<label class="sc-f">${head}<span class="sc-num">${range ? `<input type="range" name="${nm}" data-type="number" min="${p.min}" max="${p.max}" step="${step}" value="${cur}" data-sc-twin>` : ''}<input class="in" type="number" name="${nm}" data-type="number" ${range ? `min="${p.min}" max="${p.max}"` : ''} step="${step}" value="${cur}"></span></label>`;
  }
  return `<label class="sc-f">${head}<input class="in" type="text" name="${nm}" data-type="string" value="${esc(cur ?? '')}" ${p.maxLength ? `maxlength="${p.maxLength}"` : ''}></label>`;
}

function scForm() {
  const sc = S.sc;
  const f = $('[data-sc-form]');
  if (!f) return;
  if (sc.err && !sc.params.length) { f.innerHTML = `<div class="ps-low"><b aria-hidden="true">!</b><span>${esc(sc.err)}</span></div>`; return; }
  if (!sc.params.length) { f.innerHTML = `<p class="meta">${t('Dieses Modell hat keine einstellbaren Parameter. Variablen oben in der Datei (vor dem ersten Modul) erscheinen hier – mit dem Kommentar darüber als Beschriftung.')}</p>`; return; }
  const groups = new Map();
  for (const p of sc.params) { if (!groups.has(p.group)) groups.set(p.group, []); groups.get(p.group).push(p); }
  f.innerHTML = [...groups.entries()].map(([g, list]) => `<details class="sc-grp" open><summary>${esc(g)}</summary>${list.map(scField).join('')}</details>`).join('')
    + `<div class="bar-row" style="margin:0.75rem 0 0"><button type="button" class="b b-sm" data-sc-act="resetall">${t('Alles zurücksetzen')}</button></div>`;
}

function scReadField(el) {
  const name = el.name;
  const p = S.sc.params.find((x) => x.name === name);
  if (!p) return;
  const type = el.dataset.type;
  let v;
  if (type === 'boolean') v = el.checked;
  else if (type === 'vector') v = $$(`[data-sc-form] input[name="${CSS.escape(name)}"]`).map((x) => Number(x.value));
  else if (type === 'number' || (p.type === 'number' && p.options)) v = Number(el.value);
  else v = el.value;
  if (type === 'number') for (const x of $$(`[data-sc-form] input[name="${CSS.escape(name)}"]`)) if (x !== el) x.value = el.value;
  S.sc.values[name] = v;
  const r = $(`[data-sc-reset="${CSS.escape(name)}"]`);
  if (r) r.hidden = JSON.stringify(v) === JSON.stringify(p.initial);
}

let scTimer = null;
function scRenderSoon(ms = 350) { clearTimeout(scTimer); scTimer = setTimeout(scRender, ms); }

function scQuality() { try { return localStorage.getItem('pd-scad-q') || 'fine'; } catch { return 'fine'; } }

/** Werte → OpenSCAD-Ausdrücke (wie lib/scad.js) */
function scLiteral(v) {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  if (Array.isArray(v)) return `[${v.map(scLiteral).join(',')}]`;
  return `"${String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')}"`;
}

function scDefs(fast) {
  const sc = S.sc;
  const preset = sc.model.presets.find((p) => p.id === sc.presetId);
  const vals = { ...(preset?.values || {}), ...sc.values };
  const out = [];
  for (const p of sc.params) if (p.name in vals) out.push('-D', `${p.name}=${scLiteral(vals[p.name])}`);
  if (fast) out.push('-D', '$fn=24', '-D', '$fa=12', '-D', '$fs=2');
  return out;
}

const SC_KEEP = /^(ECHO|WARNING|ERROR|TRACE|DEPRECATED|Parser error|Execution aborted|Current top level object is empty|.*error)/i;
const SC_NOISE = /Status:\s+NoError|Fontconfig|localization/i;
const scTidy = (log) => log.filter((l) => SC_KEEP.test(l) && !SC_NOISE.test(l)).map((l) => l.replace(/in file \/work\//g, 'in ')).slice(0, 200);

// ---------------------------------------------------------------- Rechnen im Browser (Web Worker)

const SCE = { state: 'idle', module: null, files: null, filesVer: null, worker: null, ready: null, seq: 0, pending: new Map(), busy: false, why: '' };

function sceBrowserOk() {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof WebAssembly.compileStreaming === 'function';
}

async function sceFiles() {
  const want = S.scadList?.libVersion || '';
  if (SCE.files && (!want || want === SCE.filesVer)) return SCE.files;
  const res = await fetch('api/scad/bundle');
  if (!res.ok) throw new Error(`Bibliothek: HTTP ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const hl = new DataView(buf.buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + hl)));
  let o = 4 + hl;
  SCE.files = head.map((f) => { const data = buf.slice(o, o + f.size); o += f.size; return { path: f.path, data }; });
  SCE.filesVer = (res.headers.get('etag') || '').replace(/"/g, '');
  SCE.engineVer = res.headers.get('x-scad-engine') || '';
  return SCE.files;
}

function sceSpawn() {
  SCE.worker?.terminate();
  const w = new Worker('scad-web-worker.js', { type: 'module' });
  SCE.worker = w;
  SCE.runs = 0;
  SCE.recycle = false;
  SCE.ready = new Promise((resolve, reject) => {
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') resolve();
      else if (m.type === 'fail') reject(new Error(m.error));
      else if (m.type === 'done') { const p = SCE.pending.get(m.id); if (p) { SCE.pending.delete(m.id); p(m); } }
    };
    w.onerror = (e) => { e.preventDefault?.(); reject(new Error(e.message || t('Der Rechen-Thread ließ sich nicht starten'))); };
  });
  const js = new URL(`vendor/openscad/openscad.mjs?v=${SCE.engineVer}`, location.href).href;
  const wasmUrl = new URL(`vendor/openscad/openscad.wasm?v=${SCE.engineVer}`, location.href).href;
  const msg = { type: 'init', jsUrl: js, wasmUrl, files: SCE.files };
  try { w.postMessage({ ...msg, module: SCE.module }); } catch { w.postMessage({ ...msg, module: null }); } // nicht jeder Browser reicht die Engine weiter
  return SCE.ready;
}

/** Engine im Browser starten (einmal laden und übersetzen, danach aus dem Cache) – false = Server rechnet */
async function sceStart() {
  if (SCE.state === 'ok') return true;
  if (SCE.state === 'off') return false;
  if (SCE.starting) return SCE.starting;
  SCE.starting = (async () => {
    try {
      if (!sceBrowserOk()) throw new Error(t('Browser kann kein WebAssembly im Hintergrund'));
      await sceFiles();
      const res = await fetch(`vendor/openscad/openscad.wasm?v=${SCE.engineVer}`);
      if (!res.ok) throw new Error(`Engine: HTTP ${res.status}`);
      SCE.module = await WebAssembly.compileStreaming(res);
      await Promise.race([sceSpawn(), new Promise((_, rej) => setTimeout(() => rej(new Error(t('Rechenkern startet nicht (Zeitüberschreitung)'))), 60000))]);
      SCE.state = 'ok';
      return true;
    } catch (err) {
      SCE.state = 'off';
      SCE.why = err.message;
      console.warn('OpenSCAD im Browser nicht möglich:', err);
      return false;
    } finally { SCE.starting = null; }
  })();
  return SCE.starting;
}

/** Ein Lauf im Browser; läuft schon einer, wird er abgebrochen (Worker neu, Engine bleibt übersetzt) */
async function sceRun(args, code, outputs) {
  await sceFiles();
  // läuft noch etwas, abbrechen; nach großen Modellen oder einigen Läufen frischer Thread (gibt Speicher frei)
  if (SCE.busy) { for (const p of SCE.pending.values()) p({ cancelled: true }); SCE.pending.clear(); SCE.busy = false; await sceSpawn(); }
  else if (SCE.recycle || SCE.filesVer !== SCE.workerFilesVer || !SCE.worker) await sceSpawn();
  SCE.workerFilesVer = SCE.filesVer;
  await SCE.ready;
  const id = ++SCE.seq;
  SCE.busy = true;
  SCE.runs = (SCE.runs || 0) + 1;
  const limit = Math.max(30, Number(S.scadList?.settings?.timeoutS) || 120) * 1000;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (!SCE.pending.has(id)) return;
      SCE.pending.delete(id);
      SCE.busy = false;
      SCE.worker?.terminate();
      SCE.worker = null;
      resolve({ rc: 1, log: [`ERROR: ${t('Abgebrochen nach {s} s – Modell zu aufwendig? Tipp: Vorschau „schnell“ oder $fn kleiner.', { s: limit / 1000 })}`], outputs: {} });
    }, limit);
    SCE.pending.set(id, (m) => {
      clearTimeout(timer);
      if (SCE.seq === id) SCE.busy = false;
      const big = Object.values(m.outputs || {}).some((b) => b.byteLength > 5e6);
      if (big || SCE.runs >= 6) SCE.recycle = true;
      resolve(m);
    });
    SCE.worker.postMessage({ type: 'run', id, args, outputs, files: [{ path: '/work/model.scad', data: new TextEncoder().encode(code) }] });
  });
}

/** Rendern im Browser → { buf, log, ms } oder Fehler mit .log */
async function sceRender(code, defs) {
  const m = await sceRun(['/work/model.scad', '-o', '/out.stl', '--export-format', 'binstl', ...(S.scadList?.settings?.backend === 'cgal' ? [] : ['--backend=manifold']), ...defs], code, ['/out.stl']);
  if (m.cancelled) return { cancelled: true };
  const out = m.outputs?.['/out.stl'];
  const log = scTidy(m.log || []);
  if (!out || out.byteLength < 84 || new DataView(out.buffer, out.byteOffset).getUint32(80, true) === 0) {
    throw Object.assign(new Error(log.filter((l) => /error|empty|aborted/i.test(l)).slice(0, 3).join(' · ') || m.error || t('Kein 3D-Objekt erzeugt (leeres Ergebnis oder nur 2D)')), { log });
  }
  return { buf: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength), log, ms: m.ms };
}

async function sceParams(code) {
  const m = await sceRun(['/work/model.scad', '-o', '/out.param'], code, ['/out.param']);
  if (m.cancelled) return null;
  const out = m.outputs?.['/out.param'];
  const log = scTidy(m.log || []);
  if (!out) return { parameters: [], log, error: log.find((l) => /error/i.test(l)) || t('Parameter konnten nicht gelesen werden') };
  const j = JSON.parse(new TextDecoder().decode(out));
  return { parameters: (j.parameters || []).map((p) => ({ ...p, group: p.group || 'Parameter' })), log };
}

/** Maße, Volumen, Dreiecke aus einer Binär-STL */
function scStlInfo(buf) {
  const dv = new DataView(buf);
  const n = dv.getUint32(80, true);
  const mn = [Infinity, Infinity, Infinity];
  const mx = [-Infinity, -Infinity, -Infinity];
  let vol = 0;
  for (let i = 0; i < n; i += 1) {
    const o = 84 + i * 50 + 12;
    const v = [];
    for (let k = 0; k < 3; k += 1) {
      const p = [dv.getFloat32(o + k * 12, true), dv.getFloat32(o + k * 12 + 4, true), dv.getFloat32(o + k * 12 + 8, true)];
      v.push(p);
      for (let a = 0; a < 3; a += 1) { if (p[a] < mn[a]) mn[a] = p[a]; if (p[a] > mx[a]) mx[a] = p[a]; }
    }
    vol += (v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0])) / 6;
  }
  const r1 = (x) => Math.round(x * 10) / 10;
  return { triangles: n, size: n ? [0, 1, 2].map((a) => r1(mx[a] - mn[a])) : [0, 0, 0], volumeCm3: Math.round(Math.abs(vol) / 100) / 10 };
}

/** Ergebnis in voller Qualität (für STL und Druckdatei): im Browser, sonst null (dann rechnet der Server) */
async function scFullStl() {
  const sc = S.sc;
  const key = JSON.stringify([sc.code, scDefs(false)]);
  if (sc.full?.key === key) return sc.full.buf;
  if (sc.useServer || !(await sceStart())) return null;
  const r = await sceRender(sc.code, scDefs(false));
  if (r.cancelled) return null;
  sc.full = { key, buf: r.buf };
  return r.buf;
}

async function scRender() {
  const sc = S.sc;
  if (!sc?.model || S.view !== 'scadedit') return;
  const n = (sc.seq = (sc.seq || 0) + 1);
  const fast = scQuality() === 'fast';
  const busy = $('[data-sc-busy]');
  const tm = setTimeout(() => { if (busy) busy.hidden = false; }, 150);
  const t0 = performance.now();
  try {
    let buf; let info;
    if (!sc.useServer && !(await sceStart())) {
      if (n !== sc.seq) return;
      scStatus({ error: t('Dieser Browser kann OpenSCAD nicht selbst rechnen: {w}', { w: SCE.why || '?' }), server: true });
      return;
    }
    if (!sc.useServer) {
      // schnell: $preview gleich in Zeile 1 (ohne Zeilenumbruch, damit Fehlermeldungen die richtige Zeile nennen)
      const r = await sceRender(fast ? `$preview = true; ${sc.code}` : sc.code, scDefs(fast));
      if (r.cancelled || n !== sc.seq) return;
      buf = r.buf;
      if (!fast) sc.full = { key: JSON.stringify([sc.code, scDefs(false)]), buf };
      info = { log: r.log, ms: r.ms, where: 'browser', fast };
    } else {
      const res = await fetch(`api/scad/${sc.id}/render`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: sc.values, presetId: sc.presetId || undefined, ...(sc.dirty ? { code: sc.code } : {}) }) });
      if (n !== sc.seq) return;
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw Object.assign(new Error(j.error || `HTTP ${res.status}`), { log: j.log });
      }
      const h = JSON.parse(atob(res.headers.get('X-Scad-Info') || '') || '{}');
      buf = await res.arrayBuffer();
      if (n !== sc.seq) return;
      info = { ...h, where: 'server' };
    }
    sc.mesh = scMesh(buf, sc.mesh?.view);
    sc.info = scStlInfo(buf);
    sc.log = info.log || [];
    info.total = Math.round(performance.now() - t0);
    scStatus(info);
    scDraw(false);
  } catch (err) {
    if (n !== sc.seq) return;
    sc.log = err.log || [err.message];
    scStatus({ error: err.message });
  } finally {
    clearTimeout(tm);
    if (n === sc.seq && busy) busy.hidden = true;
  }
}

async function scDownloadStl() {
  const sc = S.sc;
  const name = `${$('[data-sc-name]')?.value.trim() || sc.model.name}.stl`;
  const btn = $('[data-sc-act=stl]');
  if (btn) btn.disabled = true;
  try {
    const buf = await scFullStl();
    if (!buf) { location.href = `api/scad/${sc.id}/stl?values=${encodeURIComponent(JSON.stringify(sc.values))}${sc.presetId ? `&preset=${sc.presetId}` : ''}&name=${encodeURIComponent(name.replace(/\.stl$/, ''))}`; return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'model/stl' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err) { toast(err.message, true); } finally { if (btn) btn.disabled = false; }
}

function scStatus(info) {
  const sc = S.sc;
  const st = $('[data-sc-stat]');
  if (!st) return;
  const i = sc.info;
  st.innerHTML = info.error
    ? `<span class="warn">⚠ ${esc(info.error)}</span>${info.server ? ` <button class="b b-sm" data-sc-act="useserver">${t('Auf dem PrintDock-Server rechnen')}</button>` : ''}`
    : i ? `<b>${scNum(i.size[0])} × ${scNum(i.size[1])} × ${scNum(i.size[2])} mm</b> · ${t('{v} cm³ (≈ {g} g PLA voll)', { v: scNum(i.volumeCm3), g: scNum(i.volumeCm3 * 1.24, 0) })} · ${t('{n} Dreiecke', { n: i.triangles.toLocaleString(LOC) })} · ${info.cached ? t('aus dem Zwischenspeicher') : `${info.where === 'browser' ? t('gerechnet auf diesem Gerät') : t('gerechnet auf dem Server')}: ${scSec(info.ms)}`}${info.total && info.total - (info.ms || 0) > 300 ? ` (${t('gesamt {s}', { s: scSec(info.total) })})` : ''}${info.fast ? ` · <b>${t('schnelle Vorschau')}</b>` : ''}${info.backend === 'cgal' ? ' · CGAL' : ''}` : '';
  const log = sc.log || [];
  const box = $('[data-sc-log]');
  if (box) box.innerHTML = log.map((l) => `<span class="${/error/i.test(l) ? 'err' : /warning|deprecated/i.test(l) ? 'wrn' : ''}" ${/line (\d+)/i.test(l) ? `data-sc-line="${l.match(/line (\d+)/i)[1]}"` : ''}>${esc(l)}</span>`).join('\n') || `<span class="meta">${t('Keine Meldungen')}</span>`;
  const ln = $('[data-sc-logn]');
  const bad = log.filter((l) => /error|warning/i.test(l)).length;
  if (ln) ln.textContent = log.length ? `(${log.length}${bad ? `, ${t('{n} Warnungen/Fehler', { n: bad })}` : ''})` : '';
  if (info.error || log.some((l) => /error/i.test(l))) $('[data-sc-logbox]')?.setAttribute('open', '');
}

// ---------------------------------------------------------------- 3D-Ansicht (Software-Rasterung aus portal-ui.js)

function scMesh(buf, view) {
  const dv = new DataView(buf);
  const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const tris = new Float32Array(n * 9);
  const normals = new Float32Array(n * 3);
  let mn = [Infinity, Infinity, Infinity];
  let mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i += 1) {
    const o = 84 + i * 50 + 12;
    for (let k = 0; k < 9; k += 1) {
      const v = dv.getFloat32(o + k * 4, true);
      tris[i * 9 + k] = v;
      const a = k % 3;
      if (v < mn[a]) mn[a] = v;
      if (v > mx[a]) mx[a] = v;
    }
    const q = i * 9;
    const ux = tris[q + 3] - tris[q], uy = tris[q + 4] - tris[q + 1], uz = tris[q + 5] - tris[q + 2];
    const vx = tris[q + 6] - tris[q], vy = tris[q + 7] - tris[q + 1], vz = tris[q + 8] - tris[q + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    normals[i * 3] = nx / l; normals[i * 3 + 1] = ny / l; normals[i * 3 + 2] = nz / l;
  }
  if (!n) mn = mx = [0, 0, 0];
  return { tris, normals, n, cx: (mn[0] + mx[0]) / 2, cy: (mn[1] + mx[1]) / 2, cz: (mn[2] + mx[2]) / 2, r: Math.max(1, Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2), view: view || { az: -0.65, el: 0.6, zoom: 1 } };
}

const SC_COLOR = '#E0823A';
function scDraw(fast) {
  const cv = $('[data-sc-canvas]');
  const m = S.sc?.mesh;
  if (!cv || !m) return;
  if (scGl(cv, m)) return;
  if (typeof ptDraw === 'function') ptDraw(cv, m, SC_COLOR, fast);
}

// ---------------------------------------------------------------- 3D über die Grafikkarte (WebGL), Rückfall: Software

const SC_VS = `attribute vec3 p;attribute vec3 n;uniform vec3 c;uniform vec4 r;uniform vec3 s;varying float lit;
void main(){vec3 q=p-c;float x1=q.x*r.x-q.y*r.y;float y1=q.x*r.y+q.y*r.x;float Y=y1*r.z+q.z*r.w;float D=y1*r.w-q.z*r.z;
float nx=n.x*r.x-n.y*r.y;float ny1=n.x*r.y+n.y*r.x;float nY=ny1*r.z+n.z*r.w;float nD=ny1*r.w-n.z*r.z;
vec3 L=normalize(vec3(-0.45,-0.75,0.5));lit=0.32+0.68*abs(dot(vec3(nx,nD,nY),L));
gl_Position=vec4(x1*s.x,Y*s.y,D*s.z,1.0);}`;
const SC_FS = 'precision mediump float;varying float lit;uniform vec3 col;void main(){gl_FragColor=vec4(col*lit,1.0);}';

function scGl(cv, m) {
  if (cv._noGl) return false;
  let g = cv._gl;
  if (!g) {
    const gl = cv.getContext('webgl', { antialias: true, alpha: true, preserveDrawingBuffer: false });
    if (!gl) { cv._noGl = true; return false; }
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, SC_VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, SC_FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { cv._noGl = true; return false; }
    g = cv._gl = { gl, prog, pos: gl.createBuffer(), nor: gl.createBuffer(), mesh: null, loc: Object.fromEntries(['c', 'r', 's', 'col'].map((k) => [k, gl.getUniformLocation(prog, k)])), ap: gl.getAttribLocation(prog, 'p'), an: gl.getAttribLocation(prog, 'n') };
  }
  const { gl } = g;
  if (g.mesh !== m) {
    // je Ecke die Flächennormale (flach schattiert)
    const vn = new Float32Array(m.n * 9);
    for (let i = 0; i < m.n; i += 1) for (let k = 0; k < 3; k += 1) { vn[i * 9 + k * 3] = m.normals[i * 3]; vn[i * 9 + k * 3 + 1] = m.normals[i * 3 + 1]; vn[i * 9 + k * 3 + 2] = m.normals[i * 3 + 2]; }
    gl.bindBuffer(gl.ARRAY_BUFFER, g.pos); gl.bufferData(gl.ARRAY_BUFFER, m.tris, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.nor); gl.bufferData(gl.ARRAY_BUFFER, vn, gl.STATIC_DRAW);
    g.mesh = m;
  }
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.max(1, Math.round(cv.clientWidth * dpr));
  const H = Math.max(1, Math.round(cv.clientHeight * dpr));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.useProgram(g.prog);
  const { az, el, zoom } = m.view;
  const s = (Math.min(W, H) * 0.42 * zoom) / m.r;
  gl.uniform3f(g.loc.c, m.cx, m.cy, m.cz);
  gl.uniform4f(g.loc.r, Math.cos(az), Math.sin(az), Math.sin(el), Math.cos(el));
  gl.uniform3f(g.loc.s, (s * 2) / W, (s * 2) / H, 1 / (m.r * 2.2));
  const v = parseInt(SC_COLOR.slice(1), 16);
  gl.uniform3f(g.loc.col, ((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.pos); gl.enableVertexAttribArray(g.ap); gl.vertexAttribPointer(g.ap, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.nor); gl.enableVertexAttribArray(g.an); gl.vertexAttribPointer(g.an, 3, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, m.n * 3);
  return true;
}

function scBindView() {
  const cv = $('[data-sc-canvas]');
  if (!cv) return;
  const pts = new Map();
  let full = null;
  const later = () => { clearTimeout(full); full = setTimeout(() => scDraw(false), 120); };
  cv.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture(e.pointerId); $('[data-sc-hint]')?.remove(); });
  cv.addEventListener('pointermove', (e) => {
    const m = S.sc?.mesh;
    const prev = pts.get(e.pointerId);
    if (!m || !prev) return;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d0 = Math.hypot(a.x - b.x, a.y - b.y);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [c, d] = [...pts.values()];
      const d1 = Math.hypot(c.x - d.x, c.y - d.y);
      if (d0 > 0) m.view.zoom = Math.max(0.3, Math.min(8, m.view.zoom * (d1 / d0)));
    } else {
      m.view.az += (e.clientX - prev.x) * 0.012;
      m.view.el = Math.max(-1.45, Math.min(1.45, m.view.el + (e.clientY - prev.y) * 0.012));
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    scDraw(true);
  });
  const end = (e) => { if (pts.delete(e.pointerId)) later(); };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => { const m = S.sc?.mesh; if (!m) return; e.preventDefault(); m.view.zoom = Math.max(0.3, Math.min(8, m.view.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); scDraw(true); later(); }, { passive: false });
  cv.addEventListener('dblclick', () => { const m = S.sc?.mesh; if (m) { m.view = { az: -0.65, el: 0.5, zoom: 1 }; scDraw(false); } });
}
window.addEventListener('resize', () => { if (S.view === 'scadedit') scDraw(false); });

// ---------------------------------------------------------------- Code

function scGutter() {
  const ta = $('[data-sc-code]');
  const g = $('.sc-gutter');
  if (!ta || !g) return;
  const n = ta.value.split('\n').length;
  if (g.dataset.n !== String(n)) { g.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); g.dataset.n = n; }
  g.scrollTop = ta.scrollTop;
}

function scSetDirty(on) {
  S.sc.dirty = on;
  const dot = $('[data-sc-dirty]');
  if (dot) dot.hidden = !on;
}

/** Code geändert → Parameter neu lesen (Formular), dann rendern */
async function scApplyCode() {
  const sc = S.sc;
  try {
    const r = (!sc.useServer && SCE.state === 'ok' && (await sceParams(sc.code))) || (await api('scad/params', { method: 'POST', body: { code: sc.code } }));
    sc.params = r.parameters;
    sc.err = r.error || null;
    for (const k of Object.keys(sc.values)) if (!sc.params.some((p) => p.name === k)) delete sc.values[k];
    scForm();
  } catch (err) { toast(err.message, true); }
  scRender();
}

async function scSave() {
  const sc = S.sc;
  const name = $('[data-sc-name]')?.value.trim() || sc.model.name;
  try {
    const m = await api(`scad/${sc.id}`, { method: 'PUT', body: { name, code: sc.code } });
    sc.model = m;
    sc.params = m.parameters;
    sc.err = m.error || null;
    scSetDirty(false);
    scForm();
    toast(t('Gespeichert'));
    S.scadList = null;
  } catch (err) { toast(err.message, true); }
}

function scJumpLine(n) {
  const ta = $('[data-sc-code]');
  if (!ta) return;
  scTab('code');
  const lines = ta.value.split('\n');
  const pos = lines.slice(0, Math.max(0, n - 1)).reduce((a, l) => a + l.length + 1, 0);
  ta.focus();
  ta.setSelectionRange(pos, pos + (lines[n - 1]?.length || 0));
  ta.scrollTop = Math.max(0, (n - 5) * 18);
  scGutter();
}

function scTab(k) {
  S.sc.tab = k;
  for (const b of $$('[data-sc-tab]')) b.setAttribute('aria-pressed', String(b.dataset.scTab === k));
  for (const p of $$('[data-sc-pane]')) p.hidden = p.dataset.scPane !== k;
  if (k === 'code') scGutter();
}

// ---------------------------------------------------------------- Dialoge

function scNewDialog() {
  const d = openDialog(`<form class="dlg" method="dialog"><h2>${t('Neues Modell')}</h2>
    <label>${t('Name')}<input name="name" required value="${esc(t('Schlüsselanhänger'))}"></label>
    <label>${t('Beschreibung')}<input name="desc" placeholder="${esc(t('optional'))}"></label>
    <p class="meta">${t('Startet mit einem Beispiel (Schlüsselanhänger mit Namen), das zeigt, wie Kommentare zum Formular werden. Den Code kannst du danach komplett ersetzen.')}</p>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Anlegen')}</button></div></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { const m = await api('scad', { method: 'POST', body: { name: f.name.value, desc: f.desc.value } }); d.close(); S.scadList = null; scOpen(m.id); } catch (err) { formError(d, err.message); }
  });
}

async function scUpload(list) {
  let last = null;
  for (const file of list) {
    if (file.size > 2 * 1024 * 1024) { toast(t('{n} ist zu groß (max. 2 MB)', { n: file.name }), true); continue; }
    const code = await file.text();
    const m = await run(() => api('scad', { method: 'POST', body: { fileName: file.name, code } }));
    if (m) last = m;
  }
  S.scadList = null;
  if (list.length === 1 && last) scOpen(last.id);
  else { toast(t('Hochgeladen')); reload('scad'); render(); }
}

function scLibDialog() {
  const draw = (lib) => {
    const groups = new Map();
    for (const f of lib) { const top = f.name.includes('/') ? f.name.split('/')[0] : ''; if (!groups.has(top)) groups.set(top, []); groups.get(top).push(f); }
    const kb = (n) => (n > 1048576 ? `${scNum(n / 1048576)} MB` : `${scNum(n / 1024, 0)} KB`);
    return [...groups.entries()].map(([top, l]) => (top
      ? `<div class="row sc-lrow"><div class="c-main"><b>📁 ${esc(top)}</b><div class="meta">${t('{n} Dateien · {s}', { n: l.length, s: kb(l.reduce((a, f) => a + f.size, 0)) })} · <code>use &lt;${esc(top)}/…&gt;</code></div></div><div class="acts"><button class="x del" data-sc-libdel="${esc(top)}" title="${esc(t('Löschen'))}">${ICON.trash}</button></div></div>`
      : l.map((f) => `<div class="row sc-lrow"><div class="c-main"><b>${f.font ? '🔤' : '📄'} ${esc(f.name)}</b><div class="meta">${kb(f.size)}${f.font ? ` · ${t('Schrift')}` : ` · <code>use &lt;${esc(f.name)}&gt;</code>`}</div></div><div class="acts"><button class="x del" data-sc-libdel="${esc(f.name)}" title="${esc(t('Löschen'))}">${ICON.trash}</button></div></div>`).join(''))).join('') || `<div class="empty">${t('Noch nichts hochgeladen.')}</div>`;
  };
  const d = openDialog(`<form class="dlg" method="dialog"><h2>${t('Bibliotheken & Schriften')}</h2>
    <p class="meta">${t('Gilt für alle Modelle. Lade einzelne .scad-Dateien und Schriften (.ttf/.otf) hoch oder ein ZIP – zum Beispiel BOSL2 direkt von GitHub (Ordner wird zu „BOSL2“). Schriften nutzt du über ihren Namen: text("Hallo", font="Roboto").')}</p>
    <label class="b">${t('Dateien hochladen …')}<input type="file" multiple hidden data-sc-libup accept=".scad,.ttf,.otf,.zip,.stl,.svg,.dxf,.png,.dat,.json,.csv"></label>
    <div class="list" data-sc-libl style="margin-top:0.75rem">${draw(S.scadList?.lib || [])}</div>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" data-close>${t('Schließen')}</button></div></form>`);
  d.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-sc-libup]')) return;
    for (const file of e.target.files) {
      try {
        const res = await fetch('api/scad/lib', { method: 'POST', headers: { 'X-Filename': encodeURIComponent(file.name) }, body: file });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
        if (S.scadList) S.scadList.lib = j.lib;
        $('[data-sc-libl]', d).innerHTML = draw(j.lib);
        toast(t('{n} Datei(en) übernommen', { n: j.added }));
      } catch (err) { formError(d, `${file.name}: ${err.message}`); }
    }
    e.target.value = '';
  });
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sc-libdel]');
    if (!b) return;
    e.preventDefault();
    if (!(await confirmBox(t('Löschen?'), b.dataset.scLibdel, t('Löschen'), 'b-fault'))) return;
    const r = await run(() => api(`scad/lib/${b.dataset.scLibdel.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE' }));
    if (r) { if (S.scadList) S.scadList.lib = r.lib; $('[data-sc-libl]', d).innerHTML = draw(r.lib); }
  });
}

async function scExportDialog() {
  const sc = S.sc;
  const partsList = await api('parts').catch(() => null);
  const plist = (Array.isArray(partsList) ? partsList : partsList?.parts || []).filter((p) => p && p.id && p.name);
  const preset = sc.model.presets.find((p) => p.id === sc.presetId);
  const def = `${sc.model.name}${preset ? ` – ${preset.name}` : ''}`;
  const resl = on('reslice') && S.printers?.length;
  const d = openDialog(`<form class="dlg" method="dialog"><h2>${t('Druckdatei anlegen')}</h2>
    <p class="meta">${t('PrintDock rendert das Modell mit den aktuellen Werten als STL, legt die Datei in die Dateien und ordnet sie einem Teil zu.')}</p>
    <label>${t('Dateiname')}<input name="fileName" value="${esc(def)}" required></label>
    <label>${t('Teil')}<select name="partId"><option value="">${esc(t('Neues Teil …'))}</option>${plist.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
    <label data-sc-pn>${t('Name des neuen Teils')}<input name="partName" value="${esc(def)}"></label>
    ${resl ? `<fieldset><legend>${t('Gleich slicen für (Umslicen)')}</legend>${S.printers.map((p) => `<label class="check"><input type="checkbox" name="pr" value="${esc(p.id)}"> ${esc(p.name)}</label>`).join('')}<p class="meta">${t('Der Helfer auf deinem PC slict die STL mit OrcaSlicer – mit den Einstellungen, die PrintDock für den Drucker gelernt hat.')}</p></fieldset>` : ''}
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Anlegen')}</button></div></form>`);
  const f = $('form', d);
  f.partId.addEventListener('change', () => { $('[data-sc-pn]', d).hidden = Boolean(f.partId.value); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button.b-go', d);
    btn.disabled = true;
    try {
      const meta = { values: sc.values, presetId: sc.presetId || undefined, fileName: f.fileName.value, ...(f.partId.value ? { partId: f.partId.value } : { partName: f.partName.value || f.fileName.value }), slicePrinters: $$('input[name=pr]:checked', d).map((x) => x.value) };
      if (sc.dirty) await scSave();
      const buf = await scFullStl().catch(() => null);
      let r;
      if (buf) {
        const res = await fetch(`api/scad/${sc.id}/export?meta=${encodeURIComponent(JSON.stringify(meta))}`, { method: 'POST', headers: { 'Content-Type': 'model/stl' }, body: buf });
        r = await res.json();
        if (!res.ok) throw new Error(r.error || `HTTP ${res.status}`);
      } else r = await api(`scad/${sc.id}/export`, { method: 'POST', body: meta });
      d.close();
      const errs = (r.jobs || []).filter((j) => j.error);
      toast(`${t('Druckdatei „{f}“ angelegt – Teil „{p}“', { f: r.file.name, p: r.part?.name || '–' })}${r.jobs?.length ? ` · ${t('{n} Slice-Auftrag/-Aufträge', { n: r.jobs.length - errs.length })}` : ''}${errs.length ? ` · ${errs.map((x) => x.error).join(', ')}` : ''}`, Boolean(errs.length));
      reload('files');
    } catch (err) { btn.disabled = false; formError(d, err.message); }
  });
}

function scPresetDialog() {
  const sc = S.sc;
  const cur = sc.model.presets.find((p) => p.id === sc.presetId);
  const d = openDialog(`<form class="dlg" method="dialog"><h2>${t('Als Vorlage speichern')}</h2>
    <p class="meta">${t('Speichert die aktuellen Werte unter einem Namen – z. B. „Lüftergitter 120 mm“. Gleicher Name überschreibt.')}</p>
    <label>${t('Name')}<input name="name" required value="${esc(cur?.name || '')}"></label>
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${cur ? `<button type="button" class="b b-fault" data-sc-pdel>${t('Vorlage löschen')}</button>` : ''}<span style="flex:1"></span><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`);
  const f = $('form', d);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const vals = { ...(cur?.values || {}), ...sc.values };
      sc.model = await api(`scad/${sc.id}/presets`, { method: 'POST', body: { name: f.name.value, values: vals } });
      sc.presetId = sc.model.presets.find((p) => p.name.toLowerCase() === f.name.value.trim().toLowerCase())?.id || '';
      scPresets();
      d.close();
      toast(t('Vorlage gespeichert'));
    } catch (err) { formError(d, err.message); }
  });
  d.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-sc-pdel]')) return;
    const m = await run(() => api(`scad/${sc.id}/presets/${cur.id}`, { method: 'DELETE' }));
    if (m) { sc.model = m; sc.presetId = ''; scPresets(); d.close(); }
  });
}

// ================================================================ Ereignisse

VIEW_FN.scad = vScad;
VIEW_FN.scadedit = vScadEdit;

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-sc-act],[data-sc-open],[data-sc-tab],[data-sc-reset],[data-sc-line],[data-sc-del]');
  if (!el) return;
  const ds = el.dataset;
  if (ds.scDel) {
    e.preventDefault();
    const name = S.scadList?.models.find((m) => m.id === ds.scDel)?.name || S.sc?.model?.name || '';
    if (!(await confirmBox(t('Modell löschen?'), t('„{n}“ wird gelöscht, samt Vorlagen. Bereits angelegte Druckdateien und Teile bleiben erhalten.', { n: name }), t('Löschen'), 'b-fault'))) return;
    if (!(await run(() => api(`scad/${ds.scDel}`, { method: 'DELETE' }), t('Gelöscht')))) return;
    if (S.sc?.id === ds.scDel) { S.sc = null; try { sessionStorage.removeItem('pd-scad'); } catch {} }
    S.scadList = null;
    if (S.view === 'scadedit') setView('scad'); else render();
    return;
  }
  if (ds.scOpen) { e.preventDefault(); return scOpen(ds.scOpen); }
  if (ds.scTab) return scTab(ds.scTab);
  if (ds.scLine) return scJumpLine(Number(ds.scLine));
  if (ds.scReset) {
    e.preventDefault();
    delete S.sc.values[ds.scReset];
    const preset = S.sc.model.presets.find((p) => p.id === S.sc.presetId);
    if (preset && ds.scReset in preset.values) S.sc.values[ds.scReset] = preset.values[ds.scReset];
    scForm();
    return scRenderSoon(0);
  }
  const a = ds.scAct;
  if (a === 'new') return scNewDialog();
  if (a === 'lib') return scLibDialog();
  if (a === 'save') return scSave();
  if (a === 'render') return scApplyCode();
  if (a === 'export') return scExportDialog();
  if (a === 'stl') return scDownloadStl();
  if (a === 'useserver') { S.sc.useServer = true; return scRenderSoon(0); }
  if (a === 'savepreset') return scPresetDialog();
  if (a === 'resetall') { S.sc.values = {}; S.sc.presetId = ''; scPresets(); scForm(); return scRenderSoon(0); }
});

document.addEventListener('input', (e) => {
  if (e.target.closest('[data-sc-form]')) { scReadField(e.target); scRenderSoon(e.target.type === 'text' ? 500 : 300); return; }
  if (e.target.matches('[data-sc-code]')) { S.sc.code = e.target.value; scSetDirty(true); scGutter(); }
  if (e.target.matches('[data-sc-name]')) scSetDirty(true);
});

document.addEventListener('change', async (e) => {
  if (e.target.matches('[data-sc-upload]')) { await scUpload([...e.target.files]); e.target.value = ''; return; }
  if (e.target.matches('[data-sc-quality]')) { try { localStorage.setItem('pd-scad-q', e.target.value); } catch {} scRenderSoon(0); return; }
  if (e.target.matches('[data-sc-preset]')) {
    const sc = S.sc;
    sc.presetId = e.target.value;
    const p = sc.model.presets.find((x) => x.id === sc.presetId);
    sc.values = p ? { ...p.values } : {};
    scForm();
    scRenderSoon(0);
  }
});

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-sc-set]');
  if (!f) return;
  e.preventDefault();
  const r = await run(() => api('scad/settings', { method: 'PUT', body: { backend: f.backend.value, timeoutS: Number(f.timeoutS.value) } }), t('Gespeichert'));
  if (r && S.scadList) S.scadList.settings = r;
});

document.addEventListener('scroll', (e) => { if (e.target?.matches?.('[data-sc-code]')) scGutter(); }, true);

document.addEventListener('keydown', (e) => {
  if (S.view !== 'scadedit' || !S.sc?.model) return;
  const ta = e.target.matches?.('[data-sc-code]') ? e.target : null;
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); scSave(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); scApplyCode(); return; }
  if (ta && e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b, value } = ta;
    ta.value = `${value.slice(0, a)}  ${value.slice(b)}`;
    ta.setSelectionRange(a + 2, a + 2);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
});

// Ungespeicherten Code nicht aus Versehen verlieren
window.addEventListener('beforeunload', (e) => { if (S.sc?.dirty) { e.preventDefault(); e.returnValue = ''; } });

// ================================================================ Verkauf: Modell statt fester Datei (personalisiert)

const SC_SOURCES = [['', '– Standard/Vorlage –'], ['personalization', 'Personalisierung des Käufers'], ['variant', 'Variante (z. B. Farbe, Größe)'], ['firstName', 'Vorname des Käufers'], ['name', 'Name des Käufers'], ['number', 'Bestellnummer']];
S.scadModels = {};

/** Zuordnungsdialog: für Zeilen mit einem Modell Vorlage und Verknüpfungen anzeigen */
async function slScadRows(d) {
  for (const row of $$('.sl-mrow', d)) {
    const box = $('[data-sl-mscad]', row);
    const ref = $('[name=ref]', row).value;
    if (!box) continue;
    if (!ref.startsWith('s:')) { box.hidden = true; box.innerHTML = ''; continue; }
    const id = ref.slice(2);
    if (box.dataset.model === id) continue;
    box.dataset.model = id;
    box.hidden = false;
    box.innerHTML = `<span class="meta">${t('Lade …')}</span>`;
    try {
      const m = S.scadModels[id] || (S.scadModels[id] = await api(`scad/${id}`));
      const cur = JSON.parse(box.dataset.slMscad || '{}');
      const params = m.parameters.filter((p) => p.type !== 'boolean' && !Array.isArray(p.initial));
      box.innerHTML = `<label class="meta">${t('Vorlage')}<select class="in" name="presetId"><option value="">${esc(t('Standardwerte'))}</option>${m.presets.map((p) => `<option value="${esc(p.id)}" ${cur.presetId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <div class="sl-mbind">${params.map((p) => `<label class="meta"><span>${esc(p.caption || scHuman(p.name))}</span><select class="in" data-bind="${esc(p.name)}">${SC_SOURCES.map(([v, l]) => `<option value="${v}" ${(cur.bind?.[p.name] || '') === v ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></label>`).join('') || `<span class="meta">${t('Das Modell hat keine Text- oder Zahlenparameter.')}</span>`}</div>
        <p class="meta">${t('Für jede Bestellung rendert PrintDock das Modell mit diesen Werten und legt dafür ein eigenes Teil an – z. B. der Name aus der Personalisierung auf dem Anhänger.')}</p>`;
    } catch (err) { box.innerHTML = `<span class="warn">${esc(err.message)}</span>`; }
  }
}

function slScadRead(row) {
  const ref = $('[name=ref]', row)?.value || '';
  if (!ref.startsWith('s:')) return {};
  const bind = {};
  for (const s of $$('[data-bind]', row)) if (s.value) bind[s.dataset.bind] = s.value;
  return { presetId: $('[name=presetId]', row)?.value || null, bind };
}

/** Bestelldialog: Stand der personalisierten Teile */
function slScadSection(o) {
  const s = o.scad;
  if (!s) return '';
  return `<div class="bx-osec"><b>${t('Personalisierte Teile')}</b>
    ${s.busy ? `<span class="meta">${t('werden gerade erzeugt …')}</span>` : ''}
    ${s.error ? `<span class="warn">⚠ ${esc(s.error)}</span>` : ''}
    ${s.parts.map((p) => `<span class="meta">✓ ${esc(p.name || p.partId)}</span>`).join('')}</div>`;
}

// Modellliste für die Zuordnung im Hintergrund holen
for (const k of ['sales', 'salesmap']) {
  const f = VIEW_FN[k];
  if (!f) continue;
  VIEW_FN[k] = () => {
    if (on('scad') && !S.scadList && !S.scLoading) {
      S.scLoading = true;
      api('scad').then((r) => { S.scadList = r; }).catch(() => {}).finally(() => { S.scLoading = false; });
    }
    return f();
  };
}

/* PrintDock – Verkauf: Versandkartons aus Wellpappe für den Laser (Snapmaker Ray / LightBurn).
   Karton anlegen (Bauart, Innenmaß, Material) → Zuschnitt als LightBurn-Projekt, SVG oder DXF,
   einzeln, als voller Bogen oder für mehrere Bestellungen gemischt – jeder Karton mit eigener Gravur.
   Ergänzt sales-ui.js: Karton je Artikel, Vorschlag und Gewicht in der Bestellung, Gewicht fürs DHL-Etikett. */

{
  const g = NAV_ALL.find((x) => x.g === 'sales');
  const i = g ? g.v.findIndex((v) => v[0] === 'salesstock') : -1;
  if (g) g.v.splice(i < 0 ? g.v.length : i + 1, 0, ['salesbox', 'Versandkartons', 'sales']);
}

Object.assign(S, { boxes: null, boxCand: null });

{
  const base = loaders.sales;
  loaders.sales = async () => {
    await base();
    if (on('sales') && (S.boxes || ['salesbox', 'sales', 'salesmap'].includes(S.view))) S.boxes = await api('sales/boxes').catch(() => S.boxes);
  };
}

const bxSvg = (s) => String(s || '').replace(/^<\?xml[^>]*>\s*/, '').replace(/ width="[\d.]+mm" height="[\d.]+mm"/, '');
const bxMm = (o) => (o ? `${fmtNum(o.l)} × ${fmtNum(o.w)} × ${fmtNum(o.h)} mm` : '–');
const fmtNum = (v) => Number(v).toLocaleString(LOC, { maximumFractionDigits: 1 });
const bxBoxes = () => S.boxes?.boxes || [];
const bxStyle = (v) => S.boxes?.styles?.find((s) => s.value === v)?.label || v;
const bxShip = (b) => (b.ship?.format ? `<span class="pill pt-st ok">${esc(b.ship.format.name)}</span>` : `<span class="pill pause">${t('kein Versandformat')}</span>`);

function bxLoad() {
  if (S.boxes) return null;
  api('sales/boxes').then((r) => { S.boxes = r; render(); }).catch((err) => toast(err.message, true));
  return `${slHead(t('Versandkartons'))}<div class="empty">${t('Lade …')}</div>`;
}

// ================================================================ Übersicht

function vSalesBox() {
  const w = bxLoad();
  if (w) return w;
  const v = S.boxes;
  const s = v.settings;
  const cards = v.boxes.map((b) => `<article class="card bx-card">
      <div class="bx-thumb">${bxSvg(b.thumb)}</div>
      <div class="bx-body">
        <h3>${esc(b.name)}</h3>
        <div class="meta">${esc(t(bxStyle(b.style)))} · ${esc(b.material || '')}</div>
        <dl class="bx-dl">
          <dt>${t('Innen')}</dt><dd><b>${bxMm(b)}</b></dd>
          <dt>${t('Außen')}</dt><dd>${bxMm(b.outer)}</dd>
          <dt>${t('Zuschnitt')}</dt><dd>${b.size ? `${fmtNum(b.size.w)} × ${fmtNum(b.size.h)} mm` : '–'} ${b.fitsBed ? `<span class="meta">· ${b.perSheet > 1 ? t('{n} je Bogen', { n: b.perSheet }) : t('1 je Bogen')}</span>` : `<span class="warn">· ${t('zu groß für den Laser')}</span>`}</dd>
          <dt>${t('Gewicht')}</dt><dd>${t('Karton {g} g + Polster {p} g', { g: fmtNum(b.boxG || 0), p: fmtNum(b.padG || 0) })}</dd>
          <dt>${t('Versand')}</dt><dd>${bxShip(b)}${b.ship?.hint ? `<div class="meta">${esc(b.ship.hint.text)}</div>` : ''}</dd>
        </dl>
        ${b.error ? `<p class="warn">${esc(b.error)}</p>` : ''}
        <div class="bx-acts">
          <a class="b b-sm b-go" href="api/sales/boxes/${esc(b.id)}/file?format=lbrn2&count=1" download>${t('LightBurn')}</a>
          ${b.perSheet > 1 ? `<a class="b b-sm" href="api/sales/boxes/${esc(b.id)}/file?format=lbrn2&count=0" download title="${esc(t('So viele, wie auf einen Bogen passen'))}">${t('Bogen ({n})', { n: b.perSheet })}</a>` : ''}
          <a class="b b-sm" href="api/sales/boxes/${esc(b.id)}/file?format=svg&count=1" download>SVG</a>
          <a class="b b-sm" href="api/sales/boxes/${esc(b.id)}/file?format=dxf&count=1" download>DXF</a>
          <span style="flex:1"></span>
          <button class="b b-sm" data-bx-edit="${esc(b.id)}">${t('Bearbeiten')}</button>
        </div>
      </div>
    </article>`).join('');
  const mats = v.materials.map((m) => `<div class="row bx-mrow">
      <div class="c-main"><b>${esc(m.name)}</b><div class="meta">${t('{t} mm · {g} g/m² · Schnittbreite {k} mm', { t: fmtNum(m.thickness), g: fmtNum(m.gsm), k: Number(m.kerf).toLocaleString(LOC, { maximumFractionDigits: 2 }) })}</div></div>
      <div class="meta">${m.creaseMode === 'perf' ? t('Rillen: Perforation {a}/{b} mm', { a: fmtNum(m.perfCut), b: fmtNum(m.perfGap) }) : t('Rillen: angeritzt')}</div>
      <div class="meta">${['engrave', 'crease', 'cut'].map((k) => `<span class="bx-lay bx-${k}"></span>${fmtNum(m.laser[k].speed)} mm/min · ${fmtNum(m.laser[k].power)} %`).join('<br>')}</div>
      <div class="acts"><button class="b b-sm" data-bx-mat="${esc(m.id)}">${t('Bearbeiten')}</button></div>
    </div>`).join('');
  return `${slHead(t('Versandkartons'), `<button class="b b-sm" data-bx-act="batch">${t('Kartons für Bestellungen lasern')}</button><button class="b b-sm b-go" data-bx-act="new">${ICON.plus}${t('Neuer Karton')}</button>`)}
    <p class="meta" style="margin-top:0">${t('Kartons aus Wellpappe mit dem Laser schneiden: Innenmaß eingeben, PrintDock rechnet den Zuschnitt samt Rillen, Außenmaß, Gewicht und Versandformat. Die LightBurn-Datei bringt die Ebenen schon mit: C00 Gravur, C01 Rillen, C02 Schneiden.')}</p>
    ${v.boxes.length ? `<div class="bx-grid">${cards}</div>` : `<div class="empty"><h3>${t('Noch keine Kartons')}</h3><p>${t('Lege deinen ersten Karton an – zum Beispiel einen Versandkarton mit Deckel für deinen meistverkauften Artikel.')}</p><button class="b b-go" data-bx-act="new">${t('Neuer Karton')}</button></div>`}
    <h3 class="sl-h3">${t('Material')}</h3>
    <div class="list">${mats}</div>
    <div class="bar-row" style="margin-top:0.5rem"><button class="b b-sm" data-bx-mat="">${ICON.plus}${t('Material')}</button></div>
    <h3 class="sl-h3">${t('Laser und Versand')}</h3>
    <article class="card sl-chan"><form class="dlg" data-bx-set>
      <div class="grid2">
        <label>${t('Arbeitsbereich des Lasers (mm)')}<span class="bx-wh"><input name="bedW" type="number" min="50" value="${s.bed.w}"> × <input name="bedH" type="number" min="50" value="${s.bed.h}"></span></label>
        <label>${t('Pappbogen (mm)')}<span class="bx-wh"><input name="sheetW" type="number" min="50" value="${s.sheet.w}"> × <input name="sheetH" type="number" min="50" value="${s.sheet.h}"></span></label>
        <label>${t('Rand (mm)')}<input name="margin" type="number" min="0" step="0.5" value="${s.margin}"></label>
        <label>${t('Abstand zwischen Kartons (mm)')}<input name="gap" type="number" min="0" step="0.5" value="${s.gap}"></label>
        <label class="sl-wide">${t('Gravur (Vorlage)')}<input name="template" value="${esc(s.template)}" placeholder="${esc(t('z. B. Danke, {vorname}!'))}"><span class="meta" style="font-weight:400">${t('Platzhalter: {vorname}, {name}, {nummer} (Bestellnummer), {shop} (Firmenname), {datum}. Mit | eine neue Zeile. Leer = keine Gravur.')}</span></label>
        <label>${t('Schriftgröße (mm)')}<input name="engraveSize" type="number" min="3" max="80" value="${s.engraveSize}"></label>
        <label>${t('Gravur auf')}<select name="engraveFace">${bxFaceOpts(s.engraveFace)}</select></label>
      </div>
      <p class="meta">${t('Snapmaker Ray: 600 × 400 mm. Größere Zuschnitte meldet PrintDock als „zu groß für den Laser“.')}</p>
      <h4>${t('Versandformate (das erste passende wird vorgeschlagen)')}</h4>
      <div class="bx-fmts">${s.formats.map((f, i) => bxFmtRow(f, i)).join('')}</div>
      <p class="meta">${t('Außenmaße in mm, Gewicht in g. DHL ändert Formate gelegentlich – bitte die aktuellen Grenzen prüfen.')}</p>
      <p class="form-error" hidden></p>
      <div class="dlg-actions" style="justify-content:flex-start"><button class="b b-go">${t('Speichern')}</button><button type="button" class="b" data-bx-act="fmtAdd">${ICON.plus}${t('Format')}</button></div>
    </form></article>`;
}

const bxFaceOpts = (cur) => [['lid', 'Deckel'], ['front', 'Vorderseite'], ['none', 'keine Gravur']].map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(t(l))}</option>`).join('');
const bxFmtRow = (f = {}, i = 0) => `<div class="bx-fmt" data-i="${i}">
  <input class="in" name="fname" value="${esc(f.name || '')}" placeholder="${esc(t('Name'))}" aria-label="${esc(t('Name'))}">
  <input class="in" name="fl" type="number" value="${f.l ?? ''}" aria-label="L"><input class="in" name="fw" type="number" value="${f.w ?? ''}" aria-label="B"><input class="in" name="fh" type="number" value="${f.h ?? ''}" aria-label="H">
  <input class="in" name="fg" type="number" value="${f.maxG ?? ''}" aria-label="${esc(t('max. Gewicht'))}" title="${esc(t('max. Gewicht (g)'))}">
  <select class="in" name="fp" aria-label="${esc(t('DHL-Produkt'))}"><option value="">–</option>${(S.sales?.dhl?.products || []).map((p) => `<option value="${esc(p.value)}" ${f.product === p.value ? 'selected' : ''}>${esc(t(p.label))}</option>`).join('')}</select>
  <input type="hidden" name="fid" value="${esc(f.id || '')}">
  <button type="button" class="x del" data-bx-fdel title="${esc(t('Entfernen'))}">${ICON.trash}</button></div>`;

// ================================================================ Karton bearbeiten (mit Live-Vorschau)

function bxEditDialog(id) {
  const v = S.boxes;
  const b = id ? v.boxes.find((x) => x.id === id) : { name: '', style: '0427', l: 150, w: 100, h: 50, materialId: v.materials[0]?.id, padG: 10, engraveFace: v.settings.engraveFace, engraveText: '' };
  const d = openDialog(`<form class="dlg bx-dlg" method="dialog">
    <h2>${id ? t('Karton bearbeiten') : t('Neuer Karton')}</h2>
    <div class="bx-split">
      <div>
        <label>${t('Name')}<input name="name" value="${esc(b.name)}" required placeholder="${esc(t('z. B. Mailer S'))}"></label>
        <label>${t('Bauart')}<select name="style">${v.styles.map((s) => `<option value="${s.value}" ${b.style === s.value ? 'selected' : ''}>${esc(t(s.label))}</option>`).join('')}</select></label>
        <p class="meta" data-bx-hint>${esc(t(v.styles.find((s) => s.value === b.style)?.hint || ''))}</p>
        <div class="three">
          <label>${t('Länge innen')}<input name="l" type="number" min="10" max="1000" step="1" value="${b.l}"></label>
          <label>${t('Breite innen')}<input name="w" type="number" min="10" max="1000" step="1" value="${b.w}"></label>
          <label>${t('Höhe innen')}<input name="h" type="number" min="10" max="1000" step="1" value="${b.h}"></label>
        </div>
        <div class="two">
          <label>${t('Material')}<select name="materialId">${v.materials.map((m) => `<option value="${esc(m.id)}" ${b.materialId === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
          <label>${t('Polster/Füllung (g)')}<input name="padG" type="number" min="0" value="${b.padG ?? 10}"></label>
        </div>
        <div class="two">
          <label>${t('Gravur auf')}<select name="engraveFace">${bxFaceOpts(b.engraveFace)}</select></label>
          <label>${t('Eigene Gravur-Vorlage')}<input name="engraveText" value="${esc(b.engraveText || '')}" placeholder="${esc(v.settings.template)}"></label>
        </div>
        <label>${t('Notiz')}<input name="note" value="${esc(b.note || '')}"></label>
        <div class="bx-info" data-bx-info></div>
      </div>
      <div><div class="bx-prev" data-bx-prev><div class="empty">${t('Lade …')}</div></div>
        <p class="meta">${t('Zuschnitt von außen gesehen: rot schneiden, blau rillen, schwarz gravieren. Die Gravur steht hier auf dem Kopf – auf dem gefalteten Karton ist sie richtig herum.')}</p></div>
    </div>
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${id ? `<button type="button" class="b b-fault" data-bx-del="${esc(id)}">${t('Löschen')}</button>` : ''}<span style="flex:1"></span><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`, { wide: true, cls: 'bx-wide' });
  const f = $('form', d);
  const body = () => ({ name: f.name.value.trim(), style: f.style.value, l: Number(f.l.value), w: Number(f.w.value), h: Number(f.h.value), materialId: f.materialId.value, padG: Number(f.padG.value), engraveFace: f.engraveFace.value, engraveText: f.engraveText.value.trim(), note: f.note.value.trim() });
  let timer = null;
  let seq = 0;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const n = ++seq;
      $('[data-bx-hint]', d).textContent = t(v.styles.find((s) => s.value === f.style.value)?.hint || '');
      try {
        const r = await api('sales/boxes/preview', { method: 'POST', body: body() });
        if (n !== seq) return;
        $('[data-bx-prev]', d).innerHTML = bxSvg(r.svg);
        const i = r.info;
        const bed = v.settings.bed;
        $('[data-bx-info]', d).innerHTML = `<dl class="bx-dl">
          <dt>${t('Außen')}</dt><dd><b>${bxMm(i.outer)}</b></dd>
          <dt>${t('Zuschnitt')}</dt><dd>${fmtNum(i.size.w)} × ${fmtNum(i.size.h)} mm ${i.fitsBed ? `<span class="meta">· ${t('passt auf den Laser ({w} × {h})', { w: bed.w, h: bed.h })}${i.perSheet > 1 ? ` · ${t('{n} je Bogen', { n: i.perSheet })}` : ''}</span>` : `<b class="warn">· ${t('zu groß für den Laser ({w} × {h})', { w: bed.w, h: bed.h })}</b>`}</dd>
          <dt>${t('Karton')}</dt><dd>${t('{g} g · {a} cm² Pappe · {m} m Schnitt', { g: fmtNum(i.boxG), a: fmtNum(i.areaCm2), m: fmtNum(i.cutLengthM) })}</dd>
          <dt>${t('Versand')}</dt><dd>${bxShip(i)} <span class="meta">${t('(Karton + Polster, ohne Ware)')}</span>${i.ship?.hint ? `<div class="meta">${esc(i.ship.hint.text)}${i.ship.hint.maxH ? ` <button type="button" class="b b-sm" data-bx-seth="${i.ship.hint.maxH}">${t('Höhe {h} mm übernehmen', { h: i.ship.hint.maxH })}</button>` : ''}</div>` : ''}</dd>
        </dl>`;
        formError(d, '');
      } catch (err) { if (n === seq) formError(d, err.message); }
    }, 250);
  };
  f.addEventListener('input', refresh);
  f.addEventListener('change', refresh);
  refresh();
  d.addEventListener('click', async (e) => {
    const sh = e.target.closest('[data-bx-seth]');
    if (sh) { f.h.value = sh.dataset.bxSeth; refresh(); }
    const del = e.target.closest('[data-bx-del]');
    if (del) {
      if (!(await confirmBox(t('Karton löschen?'), t('Artikel, die diesen Karton nutzen, haben danach keinen Karton mehr.'), t('Löschen'), 'b-fault'))) return;
      if (await run(() => api(`sales/boxes/${id}`, { method: 'DELETE' }), t('Gelöscht'))) { d.close(); reload('sales'); }
    }
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(id ? `sales/boxes/${id}` : 'sales/boxes', { method: id ? 'PUT' : 'POST', body: body() });
      toast(t('Gespeichert'));
      d.close();
      S.boxes = await api('sales/boxes');
      reload('sales');
    } catch (err) { formError(d, err.message); }
  });
}

// ================================================================ Material

function bxMatDialog(id) {
  const v = S.boxes;
  const m = id ? v.materials.find((x) => x.id === id) : { name: '', thickness: 3, gsm: 500, kerf: 0.2, creaseMode: 'perf', perfCut: 4, perfGap: 4, laser: v.materials[0]?.laser };
  const L = m.laser || {};
  const lay = (k, label) => `<fieldset><legend><span class="bx-lay bx-${k}"></span>${esc(t(label))}</legend><div class="three">
    <label>${t('Geschwindigkeit (mm/min)')}<input name="${k}_speed" type="number" min="1" value="${L[k]?.speed ?? ''}"></label>
    <label>${t('Leistung (%)')}<input name="${k}_power" type="number" min="0" max="100" value="${L[k]?.power ?? ''}"></label>
    ${k === 'engrave' ? `<label>${t('Zeilenabstand (mm)')}<input name="${k}_interval" type="number" min="0.02" step="0.01" value="${L[k]?.interval ?? 0.1}"></label>` : `<label>${t('Durchgänge')}<input name="${k}_passes" type="number" min="1" max="20" value="${L[k]?.passes ?? 1}"></label>`}</div></fieldset>`;
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${id ? t('Material bearbeiten') : t('Neues Material')}</h2>
    <label>${t('Name')}<input name="name" value="${esc(m.name)}" required placeholder="${esc(t('z. B. Wellpappe 3 mm braun'))}"></label>
    <div class="three">
      <label>${t('Dicke (mm)')}<input name="thickness" type="number" min="0.3" max="10" step="0.1" value="${m.thickness}"></label>
      <label>${t('Grammatur (g/m²)')}<input name="gsm" type="number" min="50" value="${m.gsm}"></label>
      <label>${t('Schnittbreite (mm)')}<input name="kerf" type="number" min="0" max="1" step="0.01" value="${m.kerf}"></label>
    </div>
    <label>${t('Rillen')}<select name="creaseMode"><option value="perf" ${m.creaseMode === 'perf' ? 'selected' : ''}>${t('Perforation (Schnitt – Steg – Schnitt), für dicke Wellpappe')}</option><option value="score" ${m.creaseMode === 'score' ? 'selected' : ''}>${t('Angeritzt (durchgehende Linie mit wenig Leistung)')}</option></select></label>
    <div class="two"><label>${t('Perforation: Schnitt (mm)')}<input name="perfCut" type="number" min="0.5" step="0.5" value="${m.perfCut}"></label><label>${t('Perforation: Steg (mm)')}<input name="perfGap" type="number" min="0.5" step="0.5" value="${m.perfGap}"></label></div>
    ${lay('engrave', 'Gravur (C00)')}${lay('crease', 'Rillen (C01)')}${lay('cut', 'Schneiden (C02)')}
    <p class="meta">${t('Startwerte für einen 20-W-Diodenlaser. Bitte mit einem Materialtest in LightBurn an deine Pappe anpassen. Grammatur steht oft auf der Rechnung des Pappenlieferanten; sie wird nur fürs Gewicht gebraucht.')}</p>
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${id ? `<button type="button" class="b b-fault" data-bx-mdel>${t('Löschen')}</button>` : ''}<span style="flex:1"></span><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`);
  const f = $('form', d);
  d.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-bx-mdel]')) return;
    try { S.boxes = await api(`sales/boxes/materials/${id}`, { method: 'DELETE' }); toast(t('Gelöscht')); d.close(); render(); } catch (err) { formError(d, err.message); }
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = (k) => Number(f[k].value);
    const body = {
      name: f.name.value.trim(), thickness: n('thickness'), gsm: n('gsm'), kerf: n('kerf'), creaseMode: f.creaseMode.value, perfCut: n('perfCut'), perfGap: n('perfGap'),
      laser: { engrave: { speed: n('engrave_speed'), power: n('engrave_power'), interval: n('engrave_interval') }, crease: { speed: n('crease_speed'), power: n('crease_power'), passes: n('crease_passes') }, cut: { speed: n('cut_speed'), power: n('cut_power'), passes: n('cut_passes') } },
    };
    try {
      S.boxes = await api(id ? `sales/boxes/materials/${id}` : 'sales/boxes/materials', { method: id ? 'PUT' : 'POST', body });
      toast(t('Gespeichert'));
      d.close();
      reload('sales');
    } catch (err) { formError(d, err.message); }
  });
}

// ================================================================ Kartons für Bestellungen lasern

async function bxBatchDialog() {
  const list = await run(() => api('sales/boxes/orders'));
  if (!list) return;
  const row = (o) => `<label class="check bx-orow"><input type="checkbox" name="o" value="${esc(o.id)}" ${o.pack.boxId && !o.boxCut ? 'checked' : ''} ${o.pack.boxId ? '' : 'disabled'}>
    <span><b class="ps-nr">${esc(o.number)}</b> ${esc(o.buyer)} <span class="meta">· ${esc(t(SL_STATUS[o.status]?.[0] || o.status))}</span>
    <span class="meta">${o.pack.boxId ? `· ${esc(o.pack.boxName)}${o.pack.engrave ? ` · „${esc(o.pack.engrave)}“` : ''}` : `· ${t('kein Karton zugeordnet')}`}${o.boxCut ? ` · ✓ ${t('gelasert am {d}', { d: dfmt(o.boxCut) })}` : ''}</span></span></label>`;
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Kartons für Bestellungen lasern')}</h2>
    <p class="meta">${t('PrintDock verteilt die Kartons der gewählten Bestellungen auf Pappbögen ({w} × {h} mm) – jeder mit seiner eigenen Gravur.', { w: S.boxes?.settings.sheet.w || 600, h: S.boxes?.settings.sheet.h || 400 })}</p>
    <div class="bx-olist">${list.length ? list.map(row).join('') : `<div class="empty">${t('Keine offenen Bestellungen.')}</div>`}</div>
    <div data-bx-plan></div>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button type="button" class="b" data-bx-cut>${t('Als gelasert markieren')}</button><span style="flex:1"></span><button class="b" type="button" data-close>${t('Schließen')}</button><button class="b b-go">${t('Bögen planen')}</button></div></form>`, { wide: true, cls: 'bx-wide' });
  const f = $('form', d);
  const ids = () => $$('input[name=o]:checked', d).map((x) => x.value);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const sel = ids();
    if (!sel.length) return formError(d, t('Bitte mindestens eine Bestellung wählen'));
    try {
      const r = await api('sales/boxes/plan', { method: 'POST', body: { ids: sel } });
      const q = encodeURIComponent(sel.join(','));
      $('[data-bx-plan]', d).innerHTML = `${r.skipped.length ? `<div class="ps-low"><b aria-hidden="true">!</b><span>${r.skipped.map((s) => `${esc(s.ref)}: ${esc(s.why)}`).join(' · ')}</span></div>` : ''}
        ${r.sheets.map((sh) => `<div class="bx-sheet"><div class="bar-row"><b>${t('Bogen {n} von {m}', { n: sh.n, m: r.sheets.length })}</b><span class="meta">${sh.orders.map((o) => esc(o.number)).join(', ')}</span><span style="flex:1"></span>
          <a class="b b-sm b-go" href="api/sales/boxes/plan/file?ids=${q}&sheet=${sh.n}&format=lbrn2" download>${t('LightBurn')}</a><a class="b b-sm" href="api/sales/boxes/plan/file?ids=${q}&sheet=${sh.n}&format=svg" download>SVG</a><a class="b b-sm" href="api/sales/boxes/plan/file?ids=${q}&sheet=${sh.n}&format=dxf" download>DXF</a></div>
          <div class="bx-prev">${bxSvg(sh.svg)}</div></div>`).join('')}`;
      formError(d, '');
    } catch (err) { formError(d, err.message); }
  });
  d.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-bx-cut]')) return;
    const sel = ids();
    if (!sel.length) return formError(d, t('Bitte mindestens eine Bestellung wählen'));
    if (await run(() => api('sales/boxes/cut', { method: 'POST', body: { ids: sel } }), t('Als gelasert markiert'))) { d.close(); reload('sales'); }
  });
}

// ================================================================ In der Bestellung

/** Abschnitt „Karton“ im Bestelldialog */
function slBoxSection(o) {
  if (['versendet', 'storniert'].includes(o.status)) return '';
  const p = o.pack || {};
  const boxes = bxBoxes();
  if (!boxes.length) return `<div class="bx-osec"><b>${t('Karton')}</b> <span class="meta">${t('Noch keine Versandkartons angelegt.')}</span> <a href="#salesbox" data-view="salesbox" data-close>${t('Versandkartons …')}</a></div>`;
  const auto = !o.boxId;
  const opts = `<option value="">${p.boxId && auto ? esc(t('automatisch: {b}', { b: p.boxName })) : esc(t('– kein Karton –'))}</option>${boxes.map((b) => `<option value="${esc(b.id)}" ${o.boxId === b.id ? 'selected' : ''}>${esc(b.name)} (${b.l} × ${b.w} × ${b.h})</option>`).join('')}`;
  const weight = p.weightG
    ? `${t('Versandgewicht ca. {g} g', { g: fmtNum(p.weightG) })} <span class="meta">(${t('Ware {a} g + Karton {b} g + Polster {c} g', { a: fmtNum(p.goodsG), b: fmtNum(p.boxG), c: fmtNum(p.padG) })})</span>${p.missing ? ` <span class="warn" title="${esc(t('Für mindestens einen Artikel ist kein Gewicht bekannt – in der Artikel-Zuordnung eintragen.'))}">⚠ ${t('Gewicht unvollständig')}</span>` : ''}`
    : '';
  return `<div class="bx-osec" data-bx-order="${esc(o.id)}">
    <div class="bar-row" style="margin:0;gap:0.5rem;flex-wrap:wrap"><b>${t('Karton')}</b><select class="in" data-bx-obox style="max-width:22rem">${opts}</select>${p.format ? `<span class="pill pt-st ok">${esc(p.format.name)}</span>` : ''}${o.boxCut ? `<span class="meta">✓ ${t('gelasert')}</span>` : ''}</div>
    ${p.boxId ? `<div class="meta">${weight}</div>${p.hint && !p.format ? `<div class="meta warn">${esc(p.hint.text)}</div>` : ''}
    <div class="bar-row" style="margin:0.375rem 0 0;gap:0.5rem;flex-wrap:wrap"><label class="meta" style="flex:1;min-width:14rem">${t('Gravur')}<input class="in" data-bx-otext value="${esc(p.engrave || '')}" placeholder="${esc(t('leer = keine Gravur'))}"></label>
      <a class="b b-sm b-go" data-bx-ofile="lbrn2" href="api/sales/orders/${esc(o.id)}/boxfile?format=lbrn2" download>${t('Karton lasern (LightBurn)')}</a><a class="b b-sm" data-bx-ofile="svg" href="api/sales/orders/${esc(o.id)}/boxfile?format=svg" download>SVG</a></div>` : ''}
  </div>`;
}

// ================================================================ Ereignisse

VIEW_FN.salesbox = vSalesBox;

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-bx-act],[data-bx-edit],[data-bx-mat],[data-bx-fdel]');
  if (!el) return;
  const ds = el.dataset;
  if (ds.bxAct === 'new') return bxEditDialog(null);
  if (ds.bxAct === 'batch') return bxBatchDialog();
  if (ds.bxAct === 'fmtAdd') { const box = $('.bx-fmts'); box?.insertAdjacentHTML('beforeend', bxFmtRow({}, box.children.length)); return; }
  if (ds.bxFdel !== undefined) { el.closest('.bx-fmt')?.remove(); return; }
  if (ds.bxEdit) return bxEditDialog(ds.bxEdit);
  if (ds.bxMat !== undefined) return bxMatDialog(ds.bxMat || null);
});

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-bx-set]');
  if (!f) return;
  e.preventDefault();
  const n = (k) => Number(f[k].value);
  const formats = $$('.bx-fmt', f).map((r) => ({ id: $('[name=fid]', r).value, name: $('[name=fname]', r).value.trim(), l: Number($('[name=fl]', r).value), w: Number($('[name=fw]', r).value), h: Number($('[name=fh]', r).value), maxG: Number($('[name=fg]', r).value), product: $('[name=fp]', r).value })).filter((x) => x.name && x.l && x.w && x.h);
  try {
    S.boxes = await api('sales/boxes/settings', { method: 'PUT', body: { bed: { w: n('bedW'), h: n('bedH') }, sheet: { w: n('sheetW'), h: n('sheetH') }, margin: n('margin'), gap: n('gap'), template: f.template.value, engraveSize: n('engraveSize'), engraveFace: f.engraveFace.value, formats } });
    toast(t('Gespeichert'));
    reload('sales');
  } catch (err) { formError(f, err.message); }
});

// Bestelldialog: Karton wählen, Gravurtext ändern; Download nimmt den aktuellen Text mit
document.addEventListener('change', async (e) => {
  const sec = e.target.closest('[data-bx-order]');
  if (!sec) return;
  const id = sec.dataset.bxOrder;
  let body = null;
  if (e.target.matches('[data-bx-obox]')) body = { boxId: e.target.value || null, engraveText: null };
  else if (e.target.matches('[data-bx-otext]')) body = { engraveText: e.target.value };
  if (!body) return;
  try {
    const o = await api(`sales/orders/${id}/box`, { method: 'PUT', body });
    const i = (S.slOrders || []).findIndex((x) => x.id === id);
    if (i >= 0) S.slOrders[i] = o;
    sec.outerHTML = slBoxSection(o);
  } catch (err) { toast(err.message, true); }
});
document.addEventListener('input', (e) => {
  const inp = e.target.closest('[data-bx-otext]');
  if (!inp) return;
  const sec = inp.closest('[data-bx-order]');
  for (const a of $$('[data-bx-ofile]', sec)) a.href = `api/sales/orders/${sec.dataset.bxOrder}/boxfile?format=${a.dataset.bxOfile}&text=${encodeURIComponent(inp.value)}`;
});

// Kartonliste für Bestell- und Zuordnungsdialog im Hintergrund holen
for (const k of ['sales', 'salesmap']) {
  const f = VIEW_FN[k];
  VIEW_FN[k] = () => {
    if (!S.boxes && !S.bxLoading && on('sales')) {
      S.bxLoading = true;
      api('sales/boxes').then((r) => { S.boxes = r; }).catch(() => {}).finally(() => { S.bxLoading = false; });
    }
    return f();
  };
}

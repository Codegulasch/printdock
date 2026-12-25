'use strict';
/* PrintDock – Bedienung am Handy (ab 0.39): Kopfzeile, Leiste unten, eigene Fassungen von „Heute“ und „Drucker“,
   Seite „Mehr“ und der Schnellstart. Alle anderen Seiten sind dieselben wie am Rechner.
   Wird nach menu-ui.js und find-ui.js geladen. Stil: letzter Abschnitt in index.html, alles unter html.mobil. */

const mobil = { on: false, page: null };
const mobilMq = matchMedia('(max-width:720px), (max-height:500px) and (max-width:960px)');

const M_IC = {
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
  next: '<svg class="m-next" viewBox="0 0 8 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m1.5 1.5 5 5.5-5 5.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  find: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8V4a1 1 0 0 1 1-1h4M16 3h4a1 1 0 0 1 1 1v4M21 16v4a1 1 0 0 1-1 1h-4M8 21H4a1 1 0 0 1-1-1v-4"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/></svg>',
};

// ================================================================ Wohin gehört eine Seite?

const mGroup = (g) => navGroups().find((x) => x.g === g) || null;
const mViews = (grp) => (grp ? grp.v.filter((v) => !v[5]) : []);
/** Leiste unten: Heute, Drucker und zwei Bereiche – fehlt einer (Funktion aus), rückt der nächste nach */
function mTabs() {
  const tabs = [];
  if (viewsAvailable().includes('today')) tabs.push({ id: 'today', l: 'Heute', icon: 'today', view: 'today' });
  if (viewsAvailable().includes('board')) tabs.push({ id: 'board', l: 'Drucker#pl', icon: 'printer', view: 'board' });
  for (const g of ['auftr', 'gesch', 'fil', 'bib']) {
    const grp = mGroup(g);
    if (!grp || tabs.length >= 4) continue;
    const vs = mViews(grp);
    if (vs.length) tabs.push({ id: g, l: grp.l, icon: grp.icon, ...(vs.length > 1 ? { page: g } : { view: vs[0][0] }) });
  }
  return tabs;
}
const mPageOk = (p) => p === 'more' || mViews(mGroup(p)).length > 0;
/** Gewählter Punkt in der Leiste */
function mTabNow() {
  const tabs = mTabs();
  if (mobil.page) return tabs.some((x) => x.id === mobil.page) ? mobil.page : 'more';
  if (tabs.some((x) => x.view === S.view)) return tabs.find((x) => x.view === S.view).id;
  const g = viewGroup(S.view);
  return g !== 'drucker' && tabs.some((x) => x.id === g) ? g : 'more';
}
/** Eine Ebene höher: { view } oder { page }, null = oberste Ebene */
function mUp() {
  if (mobil.page) return mobil.page === 'more' || mTabs().some((x) => x.id === mobil.page) ? null : { page: 'more' };
  if (mTabs().some((x) => x.view === S.view)) return null;
  const grp = mGroup(viewGroup(S.view));
  const parent = grp?.v.find((v) => v[0] === S.view)?.[5];
  if (parent && viewsAvailable().includes(parent)) return { view: parent };
  return grp && grp.g !== 'drucker' && mViews(grp).length > 1 ? { page: grp.g } : { page: 'more' };
}
function mTitle() {
  if (mobil.page === 'more') return t('Mehr');
  const grp = mGroup(mobil.page || viewGroup(S.view));
  if (mobil.page) return t(grp?.l || '');
  const v = grp?.v.find((x) => x[0] === S.view);
  return v ? t(S.view === 'board' ? 'Drucker#pl' : v[1]) : 'PrintDock';
}

// ================================================================ Kopfzeile und Leiste

function mHeadHTML() {
  const up = mUp();
  if (up) return `<div class="mh-row"><button type="button" class="mh-ib" data-m-up aria-label="${esc(t('Zurück'))}">${M_IC.back}</button><h1 class="mh-sub">${esc(mTitle())}</h1><button type="button" class="mh-ib" data-find aria-label="${esc(t('Suchen'))}">${M_IC.find}</button></div>`;
  if (mobil.page === 'more') return `<h1>${t('Mehr')}</h1><button type="button" class="mh-find" data-find>${M_IC.find}<span>${t('Alles durchsuchen')}</span></button>`;
  if (!mobil.page && S.view === 'today') {
    const date = new Date().toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
    return `<div class="mh-row"><div class="mh-t"><h1>${t('Heute')}</h1><small>${esc(date)}</small></div>${on('queue') ? `<button type="button" class="mh-go" data-m-start>${ICON.plus}${t('Druck starten')}</button>` : ''}</div>`;
  }
  if (!mobil.page && S.view === 'board') {
    const ps = mPrinters();
    const sel = mPrinter();
    const chips = ps.length > 1 ? `<div class="mh-ps${ps.length > 3 ? ' viele' : ''}" role="group" aria-label="${esc(t('Drucker wählen'))}">${ps.map((p) => `<button type="button" data-m-printer="${esc(p.id)}" aria-pressed="${p === sel}"><i class="sdot s-${pView(p).cls}"></i><span>${esc(p.name)}</span></button>`).join('')}</div>` : '';
    return `<h1>${t('Drucker#pl')}</h1>${chips}`;
  }
  return `<div class="mh-row"><h1>${esc(mTitle())}</h1><button type="button" class="mh-ib" data-find aria-label="${esc(t('Suchen'))}">${M_IC.find}</button></div>`;
}

const mBadge = (grp, b = badges()) => (grp?.v || []).reduce((a, v) => a + Number((b[v[0]] || '').match(/>(\d+)</)?.[1] || 0), 0);
function mNavHTML() {
  const now = mTabNow();
  const b = badges();
  const faults = Number((b.board || '').match(/>(\d+)</)?.[1] || 0);
  const item = (id, l, icon, attr, n) => `<button type="button" ${attr} ${id === now ? 'aria-current="page"' : ''}><span class="mn-ic">${icon}${n ? `<b class="mn-n">${n}</b>` : ''}</span><span>${esc(t(l))}</span></button>`;
  return mTabs().map((x) => item(x.id, x.l, NAV_ICON[x.icon] || '', x.page ? `data-m-page="${x.page}"` : `data-view="${x.view}"`, x.id === 'board' ? faults : x.id === 'today' ? 0 : mBadge(mGroup(x.id), b))).join('')
    + item('more', 'Mehr', M_IC.more, 'data-m-page="more"', S.app?.update && S.app?.me?.role !== 'operator' ? '↑' : 0);
}

function mFrame() {
  let h = $('#mhead');
  let n = $('#mnav');
  if (!h) {
    h = document.createElement('header');
    h.id = 'mhead';
    $('#app').before(h);
    n = document.createElement('nav');
    n.id = 'mnav';
    $('.content').append(n);
  }
  if (!S.app) return;
  document.documentElement.dataset.mview = mobil.page ? `m-${mobil.page}` : S.view;
  n.setAttribute('aria-label', t('Hauptnavigation'));
  h.classList.toggle('flach', Boolean(mUp()));
  morph(h, mHeadHTML());
  morph(n, mNavHTML());
}

// ================================================================ Heute

/** Drucker als Zeilen: Bild, Zustand, Fortschritt; „Platte ist frei“ liegt direkt am Drucker */
function mTodayPrinters() {
  const ps = mPrinters();
  if (!ps.length) return `<section class="td-card m-prs"><div class="td-empty">${t('Noch kein Drucker angelegt.')}</div></section>`;
  return `<section class="td-card m-prs">${ps.map((p) => {
    const v = pView(p);
    const st = p.status || {};
    const active = v.mode === 'active' && st.state;
    const f = mFile(p);
    const end = st.state !== 'paused' && st.remainingSec ? t('fertig um {t}', { t: hm(new Date(Date.now() + st.remainingSec * 1000)) }) : '';
    const sub = v.mode === 'clear' ? t('Fertig, Platte räumen') : active ? [v.lamp, st.state === 'paused' ? t(st.message || '') : end].filter(Boolean).join(', ') : ['error', 'offline'].includes(v.mode) && st.message ? `${v.lamp}, ${t(st.message)}` : v.lamp;
    const pct = Math.floor(st.progress || 0);
    return `<div class="m-pr" data-s="${v.cls}" data-id="${esc(p.id)}"><button type="button" class="m-pr-b" data-view="board" data-boardsel="${esc(p.id)}">
        <span class="m-pic">${f?.thumb ? `<img src="api/files/${esc(f.id)}/thumb" alt="" loading="lazy">` : printerArt(p)}</span>
        <span class="m-pr-t"><b>${esc(p.name)}</b><small><i class="sdot s-${v.cls}"></i><span>${esc(sub)}</span></small>${active ? `<span class="bar"><i style="width:${pct}%"></i></span>` : ''}</span>
        ${active ? `<strong class="num">${pct} %</strong>` : M_IC.next}</button>
      ${v.mode === 'clear' ? `<button type="button" class="b b-done m-wide" data-act="plateClear" data-id="${esc(p.id)}">${ICON.check}${t('Platte ist frei')}</button>` : ''}
      ${active && typeof firstLayerHTML === 'function' ? firstLayerHTML(p) : ''}</div>`;
  }).join('')}</section>`;
}
{
  const base = todayGridHTML;
  todayGridHTML = function (cards) {
    if (!mobil.on || S.arrange === 'today') return base(cards);
    const cfg = layoutCfg().today || {};
    const hidden = new Set(cfg.hidden || []);
    // Zeitachse braucht Breite – am Handy steht sie nicht auf „Heute“, das Wesentliche zeigen Drucker und „Als Nächstes“
    const keys = orderedKeys(['printers', 'todo', 'next', 'filament', 'dues', 'week'], cfg.order).filter((k) => cards[k] && !hidden.has(k));
    return keys.map((k) => (k === 'printers' ? mTodayPrinters() : cards[k])).join('');
  };
}

// Die Kennzahlen-Leiste oben auf vielen Seiten steht am Handy schon auf „Heute“ und an der Leiste unten
{
  const base = stripHTML;
  stripHTML = function () { return mobil.on ? areaSwitchHTML() : base(); };
}

// ================================================================ Drucker

const mPrinters = () => sortPrinters(S.printers).filter(inAreaP);
const mPrinter = () => { const ps = mPrinters(); return ps.find((p) => p.id === S.boardSel) || ps[0] || null; };
/** Datei zum laufenden bzw. gerade fertigen Druck (für die Vorschau) */
function mFile(p) {
  const item = S.queue.find((q) => q.printerId === p.id && (q.status === 'printing' || q.status === 'sending'));
  if (item?.file) return item.file;
  const m = pView(p).mode;
  const name = m === 'clear' ? S.history.find((h) => h.printerId === p.id)?.file || p.status?.file : ['active', 'error'].includes(m) ? p.status?.file : null;
  return name ? S.files.find((f) => f.name === name) || null : null;
}

function mBoard() {
  const p = mPrinter();
  if (!p) return areaSwitchHTML();
  const s = p.status || { state: 'offline' };
  const v = pView(p);
  const id = esc(p.id);
  const item = S.queue.find((q) => q.printerId === p.id && (q.status === 'printing' || q.status === 'sending'));
  const active = ['printing', 'preparing', 'paused'].includes(s.state);
  const file = mFile(p);
  const caps = s.capabilities || [];
  const cam = on('camera') && s.camera && s.online;
  const camOn = cam && S.cameraOpen.has(p.id);
  const pct = Math.floor(s.progress ?? 0);
  const end = s.remainingSec != null ? Date.now() + s.remainingSec * 1000 : null;
  const name = item?.part?.name || file?.name || s.file || '';

  const stage = `<div class="m-stage ${camOn ? 'cam-on' : ''}">${camOn ? '<div data-cam-slot></div>' : file?.thumb ? `<img src="api/files/${esc(file.id)}/thumb" alt="${esc(t('Vorschau'))}">` : `<span class="m-art">${printerArt(p)}</span>`}
    ${cam ? `<div class="m-seg" role="group" aria-label="${esc(t('Ansicht'))}"><button type="button" ${camOn ? 'data-act="cam"' : ''} data-id="${id}" aria-pressed="${!camOn}">${t('Teil')}</button><button type="button" ${camOn ? '' : 'data-act="cam"'} data-id="${id}" aria-pressed="${camOn}">${t('Kamera')}</button></div>` : ''}</div>`;

  let info;
  if (item?.status === 'sending') {
    const slow = item.sentAt && Date.now() - item.sentAt > 3 * 60_000;
    info = `<div class="m-now"><h2>${esc(name)}</h2><small>${slow ? t('Der Drucker hat den Druck noch nicht gemeldet.') : t('Datei geht an den Drucker …')}</small></div>${slow ? `<div class="m-acts"><button class="b" data-qresolve="ask" data-id="${esc(item.id)}">${t('Hängt?')}</button></div>` : ''}`;
  } else if (active) {
    const sub = [s.layer != null && s.totalLayers ? t('Schicht {a} von {b}', { a: s.layer, b: s.totalLayers }) : '', item?.order ? item.order.nr : ''].filter(Boolean).join(' · ');
    info = `<div class="m-now"><div><h2>${esc(name || t('Druck'))}</h2><small>${esc(s.state === 'printing' ? sub : [v.lamp, sub].filter(Boolean).join(' · '))}</small></div><strong class="num">${pct} %</strong></div>
      <div class="bar st ${v.cls}"><i style="width:${pct}%"></i></div>
      ${end ? `<div class="m-times"><span>${t('noch {d}', { d: fmtDur(s.remainingSec) })}</span><span>${t('fertig um {t}', { t: hm(new Date(end)) })}</span></div>` : ''}`;
  } else if (v.mode === 'clear') {
    info = `<div class="m-now"><div><h2>${esc(name || t('Druck ist fertig'))}</h2><small>${s.state === 'cancelled' ? t('Abgebrochen – Platte räumen') : t('Fertig – Platte räumen')}</small></div></div>
      <div class="m-acts"><button class="b b-done m-wide" data-act="plateClear" data-id="${id}">${ICON.check}${t('Platte ist frei')}</button></div>`;
  } else {
    info = `<div class="m-now"><div><h2>${esc(v.mode === 'offline' ? t('Nicht erreichbar') : v.lamp)}</h2><small>${esc(v.mode === 'offline' ? t(s.message || 'Keine Verbindung.') : v.mode === 'free' ? t('Kein aktiver Druck') : '')}</small></div></div>`;
  }
  const fault = v.mode === 'error' || (s.message && active) ? `<div class="fault"><strong>${v.mode === 'error' ? t('Störung') : t('Hinweis')}</strong>${esc(t(s.message || s.hms?.[0]?.text || 'Der Drucker meldet einen Fehler.'))}</div>` : '';

  const btn = (attr, label, cls = '') => `<button type="button" class="b ${cls}" ${attr} data-id="${id}">${label}</button>`;
  const acts = [];
  if (active) acts.push(s.state === 'paused' ? btn('data-act="cmd" data-cmd="resume"', t('Weiter'), 'b-go') : btn(`data-act="cmd" data-cmd="pause" ${s.state !== 'printing' ? 'disabled' : ''}`, t('Pause')));
  if (s.online && caps.includes('light')) acts.push(btn(`data-bact="light" data-on="${s.light ? 0 : 1}"`, s.light ? t('Licht aus') : t('Licht an')));
  const pwr = on('homeassistant') && p.settings?.powerEntity;
  if (pwr && p.power !== 'on') acts.push(btn('data-bact="power" data-on="1"', t('Einschalten')));
  if (pwr && p.power === 'on' && !active) acts.push(btn('data-bact="power" data-on="0"', t('Ausschalten')));
  if (active) acts.push(btn('data-act="cmd" data-cmd="cancel"', t('Abbrechen'), 'm-bad'));

  // Als Nächstes auf diesem Drucker
  const nextId = S.summary?.next?.[p.id];
  const next = nextId ? S.queue.find((q) => q.id === nextId) : null;
  const nextHTML = !on('queue') || item ? '' : next
    ? `<section class="m-box"><h3>${t('Als Nächstes')}</h3><div class="td-next">${thumbHTML(next.file)}<div style="min-width:0"><b>${esc(next.part?.name || next.file?.name || '–')}</b><div class="meta">${fmtDur(next.file?.meta?.estimatedSec)}</div></div>${v.mode === 'free' ? `<button class="b" data-act="qStart" data-id="${esc(next.id)}" data-printer="${id}">${t('Start')}</button>` : ''}</div>${typeof startInfoHTML === 'function' ? startInfoHTML(p) : ''}</section>`
    : v.mode === 'free' ? `<section class="m-box"><button type="button" class="b b-go m-wide" data-m-start="${id}">${t('Druck starten')}</button></section>` : '';

  const deg = (x) => (x?.current != null ? `${Math.round(x.current)} °C${x.target ? ` / ${Math.round(x.target)}` : ''}` : '–');
  const row = (l, val) => `<div class="m-kv"><span>${esc(l)}</span><b class="num">${val}</b></div>`;
  const noz = s.nozzles || [];
  const temps = s.online ? [...noz.map((n) => row(noz.length > 1 ? t('Düse {n}', { n: t(n.name) }) : t('Düse'), deg(n))), s.bed ? row(t('Druckbett'), deg(s.bed)) : '', s.chamber ? row(t('Kammer'), deg(s.chamber)) : '', ...(s.fans || []).map((f) => row(t(f.name), `${f.pct} %`))].join('') : '';
  const speed = s.online && active && caps.includes('speed') ? `<label class="m-kv"><span>${t('Geschwindigkeit')}</span><select class="in" data-bact-change="speed" data-id="${id}">${[1, 2, 3, 4].map((l) => `<option value="${l}" ${s.speed?.level === l || (!s.speed?.level && l === 2) ? 'selected' : ''}>${t(['', 'Leise', 'Standard', 'Sport', 'Turbo'][l])}</option>`).join('')}</select></label>` : '';

  const link = (attr, l, val = '') => `<button type="button" class="m-li" ${attr}><span>${esc(l)}</span><small>${esc(val)}${M_IC.next}</small></button>`;
  const due = on('maintenance') ? (S.maint?.tasks || []).filter((x) => x.printerId === p.id && x.state === 'due').length : 0;
  const more = [
    s.hms?.length ? link(`data-bact="hms" data-id="${id}"`, t('Meldungen anzeigen'), s.hms.length) : '',
    on('maintenance') ? link('data-view="maint"', t('Wartung'), due ? t('{n} fällig', { n: due }) : '') : '',
    on('queue') ? link('data-view="queue"', t('Warteschlange'), S.queue.filter((q) => q.status === 'queued' && q.printerId === p.id).length || '') : '',
    S.app?.me?.role !== 'operator' ? link(`data-act="editPrinter" data-id="${id}"`, t('Drucker einstellen')) : '',
  ].join('');
  const fil = filamentSectionHTML(p);
  return `${areaSwitchHTML()}<div class="m-board" data-id="${id}">
    <section class="m-hero">${stage}<div class="m-info">${info}${fault}${acts.length ? `<div class="m-acts n${acts.length}">${acts.join('')}</div>` : ''}</div></section>
    ${nextHTML}${fil ? `<section class="m-box m-fil">${fil}</section>` : ''}${temps || speed ? `<section class="m-box">${speed}${temps}</section>` : ''}${more ? `<section class="m-box">${more}</section>` : ''}</div>`;
}
{
  const base = VIEW_FN.board;
  VIEW_FN.board = (...a) => (mobil.on && S.printers.length ? mBoard() : base(...a));
  const tile = updateTile;
  updateTile = function (id) {
    if (!mobil.on) return tile(id);
    if (mobil.page || $('.m-board')?.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    render();
  };
}

// ================================================================ Mehr und Bereichsseiten

const mRow = (attr, l, sub = '', info = '') => `<button type="button" class="m-li" ${attr}><span>${esc(l)}${sub ? `<em>${esc(sub)}</em>` : ''}</span><small>${esc(info)}${M_IC.next}</small></button>`;

function mMore() {
  const op = S.app?.me?.role === 'operator';
  const inTabs = new Set(mTabs().map((x) => x.id));
  const avail = new Set(viewsAvailable());
  const s = S.summary || {};
  const queued = (S.queue || []).filter((q) => q.status === 'queued').length;
  const INFO = { queue: queued ? t('{n} Drucke', { n: queued }) : '', maint: s.maintDue ? t('{n} fällig', { n: s.maintDue }) : '', fil: s.spoolsLow ? t('{n} knapp', { n: s.spoolsLow }) : '' };
  const groupRow = (grp) => { const vs = mViews(grp); return mRow(vs.length > 1 ? `data-m-page="${grp.g}"` : `data-view="${vs[0][0]}"`, t(grp.l), '', INFO[grp.g] || ''); };
  const groups = navGroups().filter((g) => !['today', 'drucker', 'set'].includes(g.g) && !inTabs.has(g.g) && mViews(g).length);
  const drucker = mViews(mGroup('drucker')).filter((v) => v[0] !== 'board' && avail.has(v[0]));
  const set = mGroup('set');
  const tiles = [
    on('filament') && typeof scanDialog === 'function' ? `<button type="button" data-m-scan>${M_IC.scan}<span>${t('Spule scannen')}</span></button>` : '',
    !op && avail.has('files') ? `<label>${ICON.upload}<span>${t('Datei hochladen')}</span><input type="file" multiple data-upload aria-label="${esc(t('Datei hochladen'))}"></label>` : '',
  ].filter(Boolean);
  return `${tiles.length ? `<div class="m-tiles">${tiles.join('')}</div>` : ''}
    ${groups.length || drucker.length ? `<section class="m-box">${groups.map(groupRow).join('')}${drucker.map((v) => mRow(`data-view="${v[0]}"`, t(v[1]), '', INFO[v[0]] || '')).join('')}</section>` : ''}
    ${typeof mobilAppHTML === 'function' ? mobilAppHTML() : ''}
    <section class="m-box">${set ? groupRow(set) : ''}
      <button type="button" class="m-li" data-m-press="themeBtn"><span>${isDark() ? t('Hell anzeigen') : t('Dunkel anzeigen')}</span></button>
      ${S.app?.auth?.enabled && S.app?.me?.kind !== 'ingress' ? `<button type="button" class="m-li" data-m-logout><span>${S.app?.me?.name ? esc(t('Abmelden ({u})', { u: S.app.me.name })) : t('Abmelden')}</span></button>` : ''}</section>
    <div class="m-credit side-credit">${creditHTML()}</div>`;
}

function mGroupPage(g) {
  const grp = mGroup(g);
  const def = MENU.find((m) => m[0] === g);
  const vs = mViews(grp);
  const avail = new Set(vs.map((v) => v[0]));
  const b = badges();
  const portalLink = g === 'web' && S.app?.me?.role !== 'operator';
  const used = new Set();
  const secs = (def?.[4] || []).map(([head, items]) => {
    const rows = items.filter(([k]) => avail.has(k) || (k === 'eportal' && portalLink)).map(([k, l, d]) => {
      used.add(k);
      return mRow(k === 'eportal' ? 'data-view="remote" data-anchor-to="portal"' : `data-view="${k}"`, t(l), t(d || ''), (b[k] || '').match(/>([^<]+)</)?.[1] || '');
    }).join('');
    return rows ? `${head ? `<h3 class="m-sec">${esc(t(head))}</h3>` : ''}<section class="m-box">${rows}</section>` : '';
  }).join('');
  const rest = vs.filter((v) => !used.has(v[0]));
  return `${secs}${rest.length ? `<section class="m-box">${rest.map((v) => mRow(`data-view="${v[0]}"`, t(v[1]))).join('')}</section>` : ''}`;
}

// ================================================================ Seitenwechsel

function mOpen(page, { push = true } = {}) {
  if (!mPageOk(page)) return;
  if (push && (mobil.page !== page)) history.pushState(null, '', `#m-${page}`);
  mobil.page = page;
  S.cameraOpen.clear();
  attachCameras();
  render();
  window.scrollTo(0, 0);
}
{
  const base = setView;
  let popping = false;
  setView = function (v) {
    const target = VIEW_ALIAS[v] ? VIEW_ALIAS[v][0] : v;
    // Eigener Schritt im Verlauf: „Zurück“ am Android-Handy führt zur vorigen Seite statt aus der App
    if (mobil.on && !popping && (mobil.page || target !== S.view)) history.pushState(null, '', `#${target}`);
    mobil.page = null;
    base(v);
  };
  window.addEventListener('popstate', () => {
    if (!mobil.on) return;
    const h = location.hash.slice(1);
    const m = /^m-(\w+)$/.exec(h);
    popping = true;
    if (m && mPageOk(m[1])) mOpen(m[1], { push: false });
    else if (viewsAvailable().includes(h) && (mobil.page || h !== S.view)) setView(h);
    popping = false;
  });

  const draw = render;
  render = function () {
    if (!mobil.on || !mobil.page || !S.app) return draw();
    if (!mPageOk(mobil.page)) { mobil.page = null; return draw(); }
    renderHead();
    const html = mobil.page === 'more' ? mMore() : mGroupPage(mobil.page);
    const app = $('#app');
    if (render.last === `m-${mobil.page}`) holdScroll(() => morph(app, html));
    else app.innerHTML = html;
    render.last = `m-${mobil.page}`;
  };
  const head = renderHead;
  renderHead = function () {
    head();
    if (mobil.on) mFrame();
  };
}

/** Adresse aus einer Meldung oder einem Link öffnen: #printer=<id>, #m-more, #<Seite> */
function openHash(hash) {
  const h = String(hash || '').replace(/^#/, '');
  const p = /^printer=(.+)$/.exec(h);
  if (p) {
    S.boardSel = decodeURIComponent(p[1]);
    return setView('board');
  }
  const m = /^m-(\w+)$/.exec(h);
  if (m) return mobil.on ? mOpen(m[1]) : undefined;
  if (viewsAvailable().includes(h) || VIEW_ALIAS[h]) setView(h);
}
window.addEventListener('hashchange', () => { if (/^#printer=/.test(location.hash)) openHash(location.hash); });

document.addEventListener('click', async (e) => {
  const hit = (sel) => e.target.closest(sel);
  let el;
  if ((el = hit('[data-m-page]'))) return mOpen(el.dataset.mPage);
  if (hit('[data-m-up]')) {
    const up = mUp();
    if (!up) return;
    return up.page ? mOpen(up.page) : setView(up.view);
  }
  if ((el = hit('[data-m-printer]'))) {
    S.boardSel = el.dataset.mPrinter;
    try { localStorage.setItem('pd-board-sel', S.boardSel); } catch { /* privat */ }
    S.cameraOpen.clear();
    render();
    return window.scrollTo(0, 0);
  }
  if ((el = hit('[data-m-start]'))) return quickStart(el.dataset.mStart || null);
  if (hit('[data-m-scan]')) return scanDialog();
  if ((el = hit('[data-m-press]'))) { $(`#${el.dataset.mPress}`)?.click(); applyAppearance(); return render(); }
  if (hit('[data-m-logout]')) {
    if (typeof pushOff === 'function') await pushOff().catch(() => {});
    $('#logoutBtn').click();
  }
});

// ================================================================ Schnellstart: Datei wählen → Drucker und Filament prüfen → los

async function quickStart(printerId = null) {
  if (!S.files.some((f) => f.printable)) return toast(t('Noch keine druckfertige Datei. Erst unter Dateien hochladen oder aus dem Slicer senden.'), true);
  const st = { q: '', fileId: null, printerId: null, map: null, busy: false, seq: 0 };
  const used = new Map();
  for (const h of S.history) if (h.file && !used.has(h.file)) used.set(h.file, Date.parse(h.endedAt) || 0);
  const age = (f) => Math.max(used.get(f.name) || 0, Date.parse(f.uploadedAt) || 0);
  const wanted = printerId ? printerById(printerId) : null;
  const all = () => S.files.filter((f) => f.printable && (!wanted || profileFits(f, wanted) !== false)).sort((a, b) => age(b) - age(a));
  if (!all().length) return toast(t('Keine Datei passt zu diesem Drucker'), true);
  const mustConfirm = S.app?.plateCheck !== false;

  const d = openDialog(`<form class="m-start" method="dialog">
    <header><h2>${t('Druck starten')}</h2><button type="button" class="mh-ib" data-close aria-label="${esc(t('Schließen'))}">${M_IC.close}</button></header>
    <div class="ms-body"><h3>${t('Datei')}</h3><input class="in" type="search" data-ms-q placeholder="${esc(t('Datei suchen …'))}" aria-label="${esc(t('Datei suchen …'))}" autocomplete="off" ${all().length > 4 ? '' : 'hidden'}><div data-ms-files></div><div data-ms-printer></div></div>
    <footer data-ms-foot></footer></form>`, { cls: 'm-full' });
  const form = $('form', d);
  form.addEventListener('submit', (e) => e.preventDefault());

  const file = () => fileById(st.fileId);
  const partOf = (f) => (S.parts || []).find((p) => p.variants.some((x) => x.id === f.id));
  /** Drucker, auf denen die Datei laufen kann – passende und freie zuerst */
  const targets = () => {
    const f = file();
    const rank = (p) => (profileFits(f, p) === true ? 0 : 2) + (printerReady(p) ? 0 : 1) + (p.status?.online ? 0 : 4);
    return (wanted ? [wanted] : S.printers.filter((p) => profileFits(f, p) !== false)).slice().sort((a, b) => rank(a) - rank(b));
  };
  const drawFiles = () => {
    const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = all().filter((f) => { const h = `${f.name} ${partOf(f)?.name || ''} ${f.meta?.printerModel || ''}`.toLowerCase(); return words.every((w) => h.includes(w)); });
    const show = list.slice(0, words.length ? 20 : 4);
    // Die gewählte Datei bleibt sichtbar, bei einer Suche aber unter den Treffern
    if (st.fileId && !show.some((f) => f.id === st.fileId) && file()) show[words.length ? 'push' : 'unshift'](file());
    $('[data-ms-files]', d).innerHTML = show.length ? show.map((f) => `<button type="button" class="ms-file" data-ms-file="${esc(f.id)}" aria-pressed="${f.id === st.fileId}">${thumbHTML(f)}<span><b>${esc(partOf(f)?.name || f.name)}</b><small>${[f.meta?.printerModel, f.meta?.estimatedSec ? fmtDur(f.meta.estimatedSec) : '', f.meta?.filamentG ? `${Math.round(f.meta.filamentG)} g` : ''].filter(Boolean).map(esc).join(' · ')}</small></span><i class="ms-ok">${ICON.check}</i></button>`).join('')
      : `<p class="meta">${t('Nichts gefunden.')}</p>`;
  };
  const drawPrinter = () => {
    const box = $('[data-ms-printer]', d);
    const p = printerById(st.printerId);
    if (!st.fileId) { box.innerHTML = ''; return; }
    if (!p) { box.innerHTML = `<h3>${t('Drucker')}</h3><p class="meta">${t('Kein Drucker passt zu dieser Datei.')}</p>`; return; }
    const ts = targets();
    const s = p.status || {};
    const end = s.remainingSec != null && !printerReady(p) ? t('Druckt noch bis {t}', { t: hm(new Date(Date.now() + s.remainingSec * 1000)) }) : pView(p).lamp;
    box.innerHTML = `<h3>${t('Drucker')}</h3><div class="ms-box">
      ${ts.length > 1 ? `<select class="in" data-ms-sel aria-label="${esc(t('Drucker'))}">${ts.map((x) => `<option value="${esc(x.id)}" ${x === p ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : `<b>${esc(p.name)}</b>`}
      <small class="ms-st"><i class="sdot s-${pView(p).cls}"></i>${esc(end)}</small>
      <div data-fcheck>${st.map ? filamentMapHTML(st.map) + (typeof reserveStartHTML === 'function' ? reserveStartHTML(st.map) : '') : ''}</div></div>`;
  };
  const drawFoot = () => {
    const p = printerById(st.printerId);
    const ready = printerReady(p);
    const checked = $('[name=plate]', d)?.checked || false;
    $('[data-ms-foot]', d).innerHTML = !st.fileId || !p ? `<button type="button" class="b b-go" disabled>${t('Jetzt drucken')}</button>`
      : ready ? `${mustConfirm ? `<label class="ms-plate"><input type="checkbox" name="plate" ${checked ? 'checked' : ''}><span>${t('Druckplatte ist geräumt')}</span></label>` : ''}<p class="form-error" hidden></p><button type="button" class="b b-go" data-ms-go ${st.busy || (mustConfirm && !checked) ? 'disabled' : ''}>${t('Jetzt drucken')}</button>`
        : `<p class="meta">${!p.status?.online ? t('Der Drucker ist gerade nicht erreichbar.') : pmodeOf(null) === 'auto' ? t('Der Drucker ist noch beschäftigt. Der Druck startet von selbst, sobald du die Platte als frei meldest.') : t('Der Drucker ist noch beschäftigt. Den Druck startest du danach von Hand.')}</p><p class="form-error" hidden></p><button type="button" class="b b-go" data-ms-go ${st.busy ? 'disabled' : ''}>${t('In die Warteschlange')}</button>`;
  };
  const loadMap = async () => {
    const seq = ++st.seq;
    st.map = null;
    if (on('filament') && st.fileId && st.printerId) {
      const map = await api(`filament/mapping?printerId=${encodeURIComponent(st.printerId)}&fileId=${encodeURIComponent(st.fileId)}`).catch(() => null);
      if (seq !== st.seq) return; // inzwischen etwas anderes gewählt
      st.map = map;
    }
    drawPrinter();
  };
  const pick = (id) => {
    st.fileId = id;
    st.printerId = targets()[0]?.id || null;
    st.map = null;
    const c = $('[name=plate]', d);
    if (c) c.checked = false;
    drawFiles(); drawPrinter(); drawFoot(); loadMap();
  };

  d.addEventListener('input', (e) => { if (e.target.matches('[data-ms-q]')) { st.q = e.target.value; drawFiles(); } });
  d.addEventListener('change', (e) => {
    if (e.target.matches('[name=plate]')) return drawFoot();
    if (e.target.matches('[data-ms-sel]')) { st.printerId = e.target.value; const c = $('[name=plate]', d); if (c) c.checked = false; drawPrinter(); drawFoot(); return loadMap(); }
    const fm = e.target.closest('[data-fm]');
    if (fm && st.map) filamentMapUpdate($('[data-fcheck]', d), st.map, fm);
  });
  d.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-ms-file]');
    if (f) return pick(f.dataset.msFile);
    if (!e.target.closest('[data-ms-go]') || st.busy) return;
    const p = printerById(st.printerId);
    const now = printerReady(p);
    const plate = $('[name=plate]', d)?.checked || !mustConfirm;
    if (now && !plate) return;
    st.busy = true;
    drawFoot();
    const slotMap = st.map?.mappable && st.map.filaments.length ? st.map.suggested : undefined;
    let created = null;
    try {
      // „Einzeldruck“ beim Sofortstart: der Eintrag wartet auf unseren Start und wird nicht vorher von selbst losgeschickt
      [created] = await api('queue', { method: 'POST', body: { fileId: st.fileId, printerId: p.id, count: 1, top: now, ...(now ? { mode: 'single' } : {}) } });
      if (now) {
        const hum = on('filament') ? await api(`queue/${created.id}/humcheck?printerId=${encodeURIComponent(p.id)}${slotMap ? `&slotMap=${encodeURIComponent(slotMap.join(','))}` : ''}`).catch(() => null) : null;
        if (hum && !hum.ok) {
          // Filament zu feucht: der ausführliche Startdialog zeigt die Möglichkeiten (trocknen, trotzdem, anderer Drucker)
          d.close();
          await loaders.queue();
          return startItem(created.id, p.id);
        }
        toast(t('Wird an {p} übertragen …', { p: p.name }));
        await api(`queue/${created.id}/start`, { method: 'POST', body: { printerId: p.id, plateConfirmed: true, slotMap } });
      }
      d.close();
      toast(now ? t('Druck auf {p} gestartet', { p: p.name }) : t('Eingeplant auf {p}', { p: p.name }));
    } catch (err) {
      st.busy = false;
      // nicht gestartet: den eben angelegten Eintrag wieder entfernen, sonst entsteht beim nächsten Versuch ein zweiter
      if (created) await api(`queue/${created.id}`, { method: 'DELETE' }).catch(() => {});
      drawFoot();
      const el = $('.form-error', d);
      if (el) { el.textContent = err.message; el.hidden = false; }
    }
    reload('queue', 'summary');
  });
  pick(all()[0].id);
}

// ================================================================ Ein- und ausschalten

function mobilApply() {
  const now = mobilMq.matches;
  if (now === mobil.on) return;
  mobil.on = now;
  document.documentElement.classList.toggle('mobil', now);
  if (!now) mobil.page = null;
  boardSelect.open = false;
  render.last = null;
  if (S.app) render();
}
mobilMq.addEventListener('change', mobilApply);
mobilApply();

// Adresse beim Öffnen: Drucker aus einer Meldung oder eine Bereichsseite
{
  const p = /^#printer=(.+)$/.exec(location.hash);
  const m = /^#m-(\w+)$/.exec(location.hash);
  if (p) { S.boardSel = decodeURIComponent(p[1]); S.view = 'board'; }
  if (m) { S.view = 'today'; if (mobil.on) mobil.page = m[1]; }
}

// Farbe der Statusleiste am Handy = Farbe der Kopfzeile (eigene Themes bringen ihre Farbe selbst mit)
{
  const base = applySkin;
  applySkin = function () {
    base();
    const meta = $('meta[name="theme-color"]');
    if (meta && document.documentElement.dataset.skin !== 'custom') meta.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue(isDark() ? '--rail2' : '--rail').trim() || '#245F34');
  };
}

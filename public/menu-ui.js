/* PrintDock – Hauptmenü (ab 0.31): acht feste Bereiche links, keine Reiter oben.
     Heute · Drucker · Aufträge · Bibliothek · Filament · Geschäft · Webseiten · Einstellungen
   Hat ein Bereich mehrere Seiten, stehen sie in einer Seitennavigation in der Seite (wie in den Einstellungen).
   Die Seiten selbst und ihre Adressen (#queue, #pwartung …) bleiben unverändert.
   Muss als letztes Oberflächen-Skript geladen werden (nach allen Modulen, nach nav-ui.js). */

NAV_ICON.globe ??= '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.8 3.9 5.8 3.9 9s-1.3 6.2-3.9 9c-2.6-2.8-3.9-5.8-3.9-9s1.3-6.2 3.9-9z"/></svg>';
NAV_ICON.books ??= '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 4h4v16H4zM10 4h4v16h-4z"/><path d="m16 5 3.8-1 2.2 15.5-3.8 1z"/></svg>';
NAV_ICON.bag ??= NAV_ICON.orders;

/** [Bereich, Bezeichnung, Symbol, Untertitel, Abschnitte: [Überschrift, [[Ansicht, Bezeichnung, Beschreibung] …]]]
    Ansichten mit Eltern-Seite (6. Feld) erscheinen nicht im Seitenmenü, markiert wird die Eltern-Seite. */
const MENU = [
  ['today', 'Heute', 'today', '', [['', [['today', 'Heute', '']]]]],
  ['drucker', 'Drucker#pl', 'printer', 'Was läuft, was kommt, was war', [['', [
    ['board', 'Übersicht', 'Alle Drucker live'], ['queue', 'Warteschlange', 'Was als Nächstes gedruckt wird'],
    ['maint', 'Wartung', 'Wartungsplan der Drucker'], ['history', 'Archiv', 'Alle Drucke, nochmal drucken'], ['stats', 'Statistik', 'Zeiten, Material, Kosten'],
  ]]]],
  ['auftr', 'Aufträge', 'orders', 'Bestellungen, Anfragen und Produktion', [['', [
    ['eingang', 'Aufträge', 'Bestellungen, Anfragen und eigene Aufträge'],
  ]]]],
  ['bib', 'Bibliothek', 'books', 'Was gedruckt werden kann', [['', [
    ['parts', 'Teile', 'Druckbare Teile mit Profil'], ['files', 'Dateien', 'G-Code, 3MF, STL'], ['scad', 'Modelle', 'Parametrische OpenSCAD-Modelle'], ['reslice', 'Umslicen', 'OrcaSlicer-Helfer, gelernte Profile'],
  ]]]],
  ['fil', 'Filament', 'spool', 'Spulen, Belegung, Trocknen', [['', [
    ['spools', 'Spulen', 'Bestand und Reste'], ['slots', 'Belegung', 'Was in welchem Drucker steckt'], ['stlive', 'Station', 'NFC-Leser und Waage'],
    ['hum', 'Feuchte & Trocknen', 'Boxen, Trockner, Grenzwerte'], ['usage', 'Verbrauch', 'Was wofür verbraucht wurde'],
  ]]]],
  ['gesch', 'Geschäft', 'bag', 'Artikel, Kunden, Belege, Lager', [['', [
    ['articles', 'Artikel', 'Was du verkaufst – für alle Kanäle'],
    ['salescust', 'Kunden', 'Alle Kunden aus allen Kanälen'], ['salesinv', 'Rechnungen', 'Rechnungen, Gutschriften, DATEV'],
    ['salesstock', 'Lager', 'Fertige Teile auf Vorrat'], ['salesbox', 'Versandkartons', 'Kartons zum Lasern'],
  ]]]],
  ['laser', 'Laser', 'laser', 'Lampe und Materialtest', [['', [
    ['llamp', 'Lampe', 'Rippenlampe mit eigenem Profil'], ['lmaterial', 'Laser-Material', 'Testraster und Steckprobe'],
  ]]]],
  ['web', 'Webseiten', 'globe', 'Druckportal und die drei Seiten', [
    ['Betrieb', [['pwartung', 'Wartungsmodus', 'Alle Seiten und das Portal schalten'], ['eportal', 'Verbindung', 'Portal-Adresse und Schlüssel']]],
    ['Shop', [['partikel', 'Shop-Artikel', 'Artikel, Varianten, Bestand'], ['pversand', 'Versand & Zahlung', 'Versandstaffel, PayPal']]],
    ['Auftragsdruck', [['pmat', 'Materialien', 'Materialien und Farben'], ['pprice', 'Preise', 'Preisberechnung im Portal'], ['pgen', 'Generator', 'Parametrische Teile im Portal']]],
    ['Texte', [['pmail', 'Mailtexte', 'E-Mails an Kunden'], ['plegal', 'Rechtliches', 'AGB, Widerruf, Anbieter'], ['pset', 'Portal-Einstellungen', 'Name, Grenzen, Formate']]],
  ]],
  ['set', 'Einstellungen', 'gear', 'PrintDock einrichten', [
    ['', (typeof SET_NAV !== 'undefined' ? SET_NAV : []).filter(([k]) => k !== 'reslice').map(([k, l, , d]) => [k, l, d])],
    ['Verkauf', [['saleschan', 'Kanäle', 'Etsy, Portal-Shop, Druckportal'], ['salesrules', 'Regeln', 'Automatisch einplanen, anhalten, Lager'], ['salesset', 'Firma & Belege', 'Rechnungen, DATEV, DHL']]],
  ]],
];
/** Seiten ohne eigenen Menüeintrag: [Ansicht, Eltern-Seite] */
const MENU_HIDDEN = [['orders', 'eingang'], ['sales', 'eingang'], ['pinbox', 'eingang'], ['pshop', 'eingang'], ['scadedit', 'scad'], ['einr', 'saleschan'], ['salesmap', 'articles']];
const MENU_ICONS = Object.fromEntries((typeof SET_NAV !== 'undefined' ? SET_NAV : []).map(([k, , ic]) => [k, ic]));

{
  // vorhandene Ansichten (mit Modul und Bedingung) einsammeln und neu ordnen
  const all = new Map();
  for (const g of NAV_ALL) for (const v of g.v) all.set(v[0], v);
  const sep = { set: true };
  const SEC = { drucker: 'Produktion', bib: 'Bestand', gesch: 'Betrieb' }; // Überschriften in der Seitenleiste
  const groups = MENU.map(([g, l, icon, , secs]) => {
    const v = [];
    for (const [, items] of secs) {
      for (const [k, label] of items) {
        const o = all.get(k);
        if (o) v.push([k, label, o[2], null, o[4]]);
        for (const [hk, parent] of MENU_HIDDEN) if (parent === k && all.get(hk)) { const h = all.get(hk); v.push([hk, h[1], h[2], null, h[4], k]); }
      }
    }
    return { g, l, icon, inline: true, sep: sep[g], sec: SEC[g], v };
  }).filter((g) => g.v.length);
  // Ansichten, die (noch) keinem Bereich zugeordnet sind, nicht verlieren: an die Einstellungen hängen
  const placed = new Set(groups.flatMap((g) => g.v.map((v) => v[0])));
  const rest = [...all.values()].filter((v) => !placed.has(v[0]));
  if (rest.length) groups.find((g) => g.g === 'set')?.v.push(...rest.map((v) => [v[0], v[1], v[2], null, v[4]]));
  NAV_ALL.splice(0, NAV_ALL.length, ...groups);
  // gespeicherte Menü-Reihenfolgen mit den früheren Bereichen weiter verwenden
  Object.assign(NAV_MERGED, { drucker: ['board', 'queue', 'maint', 'arch', 'ana'], bib: ['files', 'scad'], gesch: ['sales'], web: ['portal'] });
}

/** Unterseiten des aktiven Bereichs klappen in der linken Leiste auf – es gibt nur ein Menü.
    Die Seiten selbst bekommen keine eigene Navigation mehr (Einstellungen behalten nur ihre Kasten-Optik). */
function menuSub(grp, cur) {
  const def = MENU.find((m) => m[0] === grp.g);
  if (!def) return '';
  const avail = new Set(grp.v.filter((v) => !v[5]).map((v) => v[0]));
  const sel = grp.v.find((v) => v[0] === cur)?.[5] || cur;
  const portalLink = grp.g === 'web' && S.app?.me?.role !== 'operator';
  const b = typeof badges === 'function' ? badges() : {};
  const badgeOf = (k) => b[k] || grp.v.filter((x) => x[5] === k).map((x) => b[x[0]] || '').join('');
  let count = 0;
  const html = def[4].map(([head, items]) => {
    const rows = items.filter(([k]) => avail.has(k) || (k === 'eportal' && portalLink)).map(([k, l]) => {
      count += 1;
      const target = k === 'eportal' ? 'data-view="remote" data-anchor-to="portal"' : `data-view="${k}"`;
      return `<button ${target}${sel === k ? ' aria-current="page"' : ''}><span>${esc(t(l))}</span>${badgeOf(k)}</button>`;
    }).join('');
    return rows ? `${head ? `<div class="nav-sec">${esc(t(head))}</div>` : ''}${rows}` : '';
  }).join('');
  return count > 1 ? `<div class="nav-sub">${html}</div>` : '';
}

{
  const head = renderHead;
  renderHead = function () {
    head();
    const cur = viewGroup(S.view);
    const grp = navGroups().find((g) => g.g === cur);
    const btn = grp && document.querySelector(`#nav [data-group="${cur}"]`);
    const sub = btn ? menuSub(grp, S.view) : '';
    if (!sub) return;
    btn.classList.add('open');
    btn.querySelector('.badge')?.remove(); // Zahlen stehen dann an den Unterseiten
    btn.insertAdjacentHTML('afterend', sub);
    // nach einem Seitenwechsel die gewählte Unterseite in der Leiste sichtbar halten
    if (menuSub.last !== S.view) { menuSub.last = S.view; requestAnimationFrame(() => $('#nav .nav-sub [aria-current="page"]')?.scrollIntoView({ block: 'nearest' })); }
  };
}

function menuShell(view, inner) {
  inner = String(inner ?? '');
  if (/^\s*<div class="set-(wrap|main)/.test(inner)) return inner;
  return viewGroup(view) === 'set' ? `<div class="set-main">${inner}</div>` : inner;
}

// Die bisherigen Hüllen (Einstellungen, Einrichtung) gehen in der gemeinsamen Seitennavigation auf
settingsShell = (view, inner) => menuShell(view, inner);
if (typeof einrShell === 'function') einrShell = (inner) => menuShell(S.view, inner);

{
  const wrapped = new Set();
  for (const g of NAV_ALL) {
    for (const v of g.v) {
      const k = v[0];
      const f = VIEW_FN[k];
      if (!f || wrapped.has(k) || g.g === 'today' || k === 'einr') continue;
      wrapped.add(k);
      VIEW_FN[k] = (...a) => menuShell(k, f(...a));
    }
  }
}

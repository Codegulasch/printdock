'use strict';
/* Demo: Aufnahmen der Geräte zum Durchschalten. Tippflächen in Bildpunkten der Aufnahme (480 × 320): [x, y, b, h, Ziel] */
(() => {
const X = (ziel) => [436, 0, 44, 42, ziel];
const ALLES = (ziel) => [0, 0, 480, 320, ziel];
const LEISTE = ['start-bereit', 'filament', 'printdock', 'steuerung-bereit', 'wartung', 'einstellungen'].map((z, i) => [2, 4 + i * 52, 52, 52, z]);
const nav = (...mehr) => [...LEISTE, ...mehr];
/* [Datei, Knopf, Überschrift, Satz, Tippflächen] */
const GERAETE = [
  ['d', 'PrintDock', [
    ['today', 'Heute', 'Was heute ansteht', 'Was druckt, was dich braucht und was als Nächstes kommt.'],
    ['board', 'Drucker', 'Alle Drucker nebeneinander', 'Fortschritt, Temperaturen, Filament und Steuerung, egal welche Marke.'],
    ['board-dark', 'Dunkel', 'Auch dunkel', 'Folgt dem System oder deiner Wahl.'],
    ['parts', 'Teile', 'Teile mit Varianten', 'Ein Teil, je Drucker eine passende Datei. Gedruckt wird, wo gerade frei ist.'],
    ['spools', 'Spulen', 'Das Spulenlager', 'Rest, Reservierung, Platz und Preis je Spule.'],
    ['stats', 'Statistik', 'Zahlen zur Werkstatt', 'Drucke, Erfolgsquote, Stunden und Material.'],
    ['archive', 'Archiv', 'Jeder Druck bleibt auffindbar', 'Mit Suche, Filtern und CSV-Export.'],
    ['station', 'Station', 'Die Station in PrintDock', 'Koppeln, tarieren, kalibrieren.'],
    ['setup', 'Einrichtung', 'In wenigen Schritten eingerichtet', 'Sprache, Aussehen, Akzentfarbe.'],
  ]],
  ['s', 'Screen', [
    ['start-druck', 'Druckt', 'Das Teil wächst mit', 'Tipp auf Anpassen, auf das Teil oder auf die Köpfe.', nav([68, 38, 198, 132, 'schichten-lupe'], [68, 209, 320, 50, 'filament'], [149, 264, 76, 44, 'druck-anpassen'], [392, 264, 76, 44, 'start-bereit'])],
    ['start-bereit', 'Bereit', 'Der nächste Auftrag wartet', 'Tipp auf Starten.', nav([230, 102, 130, 44, 'druck-vorbereiten'])],
    ['druck-vorbereiten', 'Vorbereiten', 'Erst prüfen, dann drucken', 'Düse, Temperatur und Bettgröße werden geprüft. Tipp auf Drucken.', [[169, 266, 298, 44, 'start-druck'], X('start-bereit')]],
    ['druck-anpassen', 'Anpassen', 'Im laufenden Druck nachstellen', 'Tempo, Fluss, Z-Offset und Temperaturen.', [[12, 52, 225, 44, 'schichten-lupe'], X('start-druck')]],
    ['schichten-lupe', 'Schichten', 'Jede Schicht ansehen', 'Mit der Düse live und geplanter Pause.', [X('start-druck')]],
    ['druck-fertig', 'Fertig', 'Druck fertig', 'Platte frei melden oder gleich den nächsten starten.', nav([68, 264, 156, 44, 'start-bereit'], [229, 264, 156, 44, 'druck-vorbereiten'])],
    ['filament', 'Filament', 'Vier Köpfe, vier Spulen', 'Tipp auf Spule wechseln.', nav([68, 266, 204, 44, 'spule-1-welche'])],
    ['spule-1-welche', 'Spule wechseln', 'Welche Spule?', 'Tipp eine Spule an.', [[12, 99, 456, 146, 'spule-2-raus'], [12, 266, 456, 44, 'filament'], X('filament')]],
    ['spule-2-raus', null, 'Altes Filament raus', 'Tipp auf Los geht’s.', [[244, 266, 224, 44, 'spule-4-abnehmen'], [12, 266, 224, 44, 'filament'], X('filament')]],
    ['spule-4-abnehmen', null, 'Alte Spule abnehmen', 'Am Gerät geht es von selbst weiter, hier tippst du auf das Bild.', [ALLES('spule-6-einstecken')]],
    ['spule-6-einstecken', null, 'Neues Filament einstecken', 'Tipp auf das Bild.', [ALLES('spule-8-fertig')]],
    ['spule-8-fertig', null, 'Fertig', 'Der Kopf druckt jetzt mit der neuen Spule.', [[244, 266, 224, 44, 'filament'], [12, 266, 224, 44, 'spule-1-welche'], X('filament')]],
    ['printdock', 'Aufträge', 'Aufträge aus PrintDock', 'Tipp einen Auftrag an oder auf Endless.', nav([68, 90, 400, 190, 'druck-vorbereiten'], [358, 38, 56, 42, 'endless-auftraege'])],
    ['endless-auftraege', 'Endless Print', 'Mehrere Drucke nacheinander', 'Tipp auf Weiter.', [[324, 266, 144, 44, 'endless-abraeumen'], X('printdock')]],
    ['endless-abraeumen', null, 'Der Kopf räumt ab', 'Die Tür bleibt offen. Den ersten Lauf beobachten.', [[12, 266, 456, 44, 'start-bereit'], X('endless-auftraege')]],
    ['steuerung-bereit', 'Steuern', 'Achsen und Köpfe von Hand', 'Kopf holen, ablegen, Bett fahren.', nav()],
    ['wartung', 'Wartung', 'Wartung mit Anleitung', 'Tipp auf Alles einmessen oder Karte.', nav([68, 151, 400, 44, 'einmessen-start'], [309, 272, 62, 44, 'bettkarte'], [377, 272, 84, 44, 'laeuft-messen'])],
    ['einmessen-start', 'Einmessen', 'Alles einmessen', 'Ein Durchlauf für vier Kalibrierungen.', [[170, 266, 296, 44, 'laeuft-messen'], [12, 266, 150, 44, 'wartung'], X('wartung')]],
    ['laeuft-messen', 'Bett vermessen', 'Punkt für Punkt', 'Der Screen zeigt, wie weit die Messung ist.', [[236, 266, 230, 44, 'wartung']]],
    ['bettkarte', 'Bettkarte', 'Die Platte als Höhenkarte', 'Mit Hinweis, ob sich die Schrauben lohnen.', [X('wartung')]],
    ['einstellungen', 'Einstellungen', 'Einstellungen', 'Tipp auf Akzentfarbe.', nav([68, 188, 400, 44, 'akzentfarbe'])],
    ['akzentfarbe', 'Akzentfarbe', 'Deine Farbe', 'Die Zustandsfarben bleiben gleich.', [X('einstellungen')]],
    ['alarm-stoerung', 'Störung', 'Nicht zu übersehen', 'Bei einer Störung wird das ganze Display rot.', [[24, 190, 432, 50, 'start-bereit']]],
  ]],
  ['t', 'Station', [
    ['ruhe', 'Bereit', 'Bereit für die nächste Spule', 'Tipp auf die Zeichnung, um eine Spule aufzulegen.', [[14, 56, 452, 190, 'erkannt'], [350, 258, 116, 50, 'menue']]],
    ['erkannt', 'Erkannt', 'Spule erkannt und gewogen', 'Tipp auf Einlegen.', [[321, 258, 145, 50, 'einlegen'], [14, 56, 452, 190, 'ruhe']]],
    ['einlegen', 'Einlegen', 'Jetzt in den Drucker', 'PrintDock ordnet die Spule dem nächsten Fach zu.', [[14, 258, 452, 50, 'ruhe']]],
    ['leerer-tag', 'Leerer Tag', 'Ein leerer Tag', 'Beschreiben oder einer Spule zuordnen.', [ALLES('neue-spule')]],
    ['neue-spule', 'Neue Spule', 'Neue Spule anlegen', 'Direkt am Gerät.', [ALLES('ruhe')]],
    ['menue', 'Menü', 'Das Menü', 'Tara, Kalibrieren, Helligkeit, WLAN und Zustand.', [ALLES('ruhe')]],
  ]],
  ['h', 'Handy', [
    ['phone', 'Heute und Drucker', 'PrintDock in der Hosentasche', 'Als App auf dem Home-Bildschirm, mit Meldungen und Spulen-Scan.'],
  ]],
];
const el = (id) => document.getElementById(id);
let g = 0, v = 0, selbst = true, sichtbar = false;
const pfad = (art, datei) => `bilder/v/${art}-${datei}.webp`;
function zeig(neuG, neuV) {
  const wechsel = neuG !== g || !el('wahl').children.length;
  g = neuG; v = neuV;
  const [art, name, ansichten] = GERAETE[g], [datei, knopf, titel, satz, tipps = []] = ansichten[v];
  if (wechsel) {
    el('wahl').innerHTML = ansichten.map((a, i) => a[1] ? `<button type="button" data-i="${i}">${a[1]}</button>` : '').join('');
    el('geraet').className = 'geraet ' + art;
  }
  /* Schritte ohne eigenen Knopf lassen den davor gedrückt */
  let k = v; while (!ansichten[k][1]) k--;
  for (const b of el('wahl').children) b.setAttribute('aria-pressed', +b.dataset.i === k);
  [...el('reiter').children].forEach((b, i) => b.setAttribute('aria-selected', i === g));
  const bild = el('ansicht');
  bild.src = pfad(art, datei); bild.alt = `${name}: ${titel}`;
  bild.classList.remove('neu'); void bild.offsetWidth; bild.classList.add('neu');
  el('titel').textContent = titel; el('satz').textContent = satz;
  for (const t of el('glas').querySelectorAll('.tipp')) t.remove();
  for (const [x, y, b, h, ziel] of tipps) {
    const zi = ansichten.findIndex((a) => a[0] === ziel), t = document.createElement('button');
    t.type = 'button'; t.className = 'tipp' + (b > 300 && h > 100 ? ' gross' : x > 56 && b < 400 ? ' zeig' : '');
    t.setAttribute('aria-label', 'Weiter zu: ' + ansichten[zi][2]);
    t.style.cssText = `left:${x / 4.8}%;top:${y / 3.2}%;width:${b / 4.8}%;height:${h / 3.2}%`;
    t.addEventListener('click', () => { selbst = false; zeig(g, zi); });
    el('glas').append(t);
  }
  const danach = ansichten[(v + 1) % ansichten.length];
  new Image().src = pfad(art, danach[0]);
}
el('reiter').innerHTML = GERAETE.map((x) => `<button type="button" role="tab">${x[1]}</button>`).join('');
[...el('reiter').children].forEach((b, i) => b.addEventListener('click', () => { selbst = false; zeig(i, 0); }));
el('wahl').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { selbst = false; zeig(g, +b.dataset.i); } });
zeig(0, 0);
/* Läuft von selbst, bis jemand etwas antippt */
new IntersectionObserver(([e]) => { sichtbar = e.isIntersecting; }, { threshold: .4 }).observe(el('geraet'));
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => { if (selbst && sichtbar) zeig(g, (v + 1) % GERAETE[g][2].length); }, 4200);
/* Abschnitte blenden beim Scrollen ein */
document.documentElement.classList.add('js');
const sehen = new IntersectionObserver((l) => l.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('da'); sehen.unobserve(x.target); } }), { rootMargin: '0px 0px -60px' });
document.querySelectorAll('.auf').forEach((x) => sehen.observe(x));
})();

'use strict';
/* Englisch (en.html): der deutsche Text ist der Schlüssel */
const EN_ABLAUF = { 'Drucker': 'Printers', 'Platte voll': 'Plate full', 'frei': 'idle', 'Spule': 'Spool', 'PETG Blau': 'PETG Blue', 'im Lager': 'in storage', 'U1, Platz T1': 'U1, slot T1', 'wartet auf den U1': 'waiting for the U1', 'druckt gerade': 'printing', 'fertig, 42 g verbraucht': 'done, 42 g used', 'Warteschlange': 'Queue', 'Vase, 1 Stück': 'Vase, 1 piece', 'Nichts geplant': 'Nothing scheduled', 'Nächster Auftrag': 'Next job', 'Starten': 'Start', 'Druck fertig': 'Print finished', 'Platte ist frei': 'Plate is clear', 'Bereit': 'Ready', 'T1: PETG Blau': 'T1: PETG Blue', 'T1 ist leer': 'T1 is empty', 'Anhalten': 'Pause', 'Abspielen': 'Play', 'Vier Köpfe, vier Farben': 'Four heads, four colours', 'Mit AMS und Kamera': 'With AMS and camera', 'Klipper und Voron': 'Klipper and Voron', 'Über Moonraker, auch OctoPrint': 'Via Moonraker, OctoPrint too', 'Mit ACE': 'With ACE', 'druckt': 'printing' };
const L = (s) => document.documentElement.lang === 'en' ? EN_ABLAUF[s] ?? s : s;
const $ = (id) => document.getElementById(id);
const klemm = (x) => Math.max(0, Math.min(1, x));
const weich = (x) => { x = klemm(x); return x * x * (3 - 2 * x); };
const FIL = '#226CCC';
const txt = (x, y, t, extra = '') => `<text x="${x}" y="${y}" font-family="Archivo, sans-serif" ${extra}>${t}</text>`;
const form = (art, x, y) => art === 'laeuft' ? `<path d="M${x} ${y - 7}l12 7l-12 7z" fill="var(--gut)"/>`
  : art === 'wartet' ? `<path d="M${x + 1} ${y - 7}h4v14h-4zM${x + 8} ${y - 7}h4v14h-4z" fill="var(--warnung)"/>`
  : `<circle cx="${x + 6}" cy="${y}" r="5.5" fill="none" stroke="var(--matt)" stroke-width="2.5"/>`;

/* Spule, flach liegend, gleiche Blickrichtung wie die Waage (34 Grad) */
function spule(cx, cy, r, h) {
  const k = .56, scheibe = (y, rr, f) => `<ellipse cx="${cx}" cy="${y}" rx="${rr}" ry="${rr * k}" fill="${f}"/>`;
  const rolle = (y0, y1, rr, f, seite) => `<path d="M${cx - rr} ${y1}V${y0}H${cx + rr}V${y1}A${rr} ${rr * k} 0 0 1 ${cx - rr} ${y1}Z" fill="${seite}"/>` + scheibe(y0, rr, f);
  const d = h * .12;
  return rolle(cy - d, cy, r, '#4A4A50', '#2A2A2E') + rolle(cy - h + d, cy - d, r * .82, FIL, '#B8531A')
    + rolle(cy - h, cy - h + d, r, '#55555C', '#333338') + scheibe(cy - h, r * .34, '#2A2A2E') + scheibe(cy - h + r * .05, r * .22, '#7C7C84');
}

/* Drucker: Rahmen, Kopf auf der Traverse, Bett, wachsende Vase */
const VASE = 'M-34 0C-52 -28 -40 -52 -26 -66C-16 -78 -22 -88 -28 -100H28C22 -88 16 -78 26 -66C40 -52 52 -28 34 0Z';
function drucker(id, art, farbe, koepfe, display) {
  const box = art !== 'offen';
  let s = '<ellipse cx="200" cy="356" rx="170" ry="14" fill="#000" opacity=".08"/>';
  s += '<path d="M60 62L92 34H372L340 62Z" fill="#55555C"/><path d="M340 62L372 34V318L340 346Z" fill="#232327"/>';
  if (box) s += '<path d="M60 62H340V346H60Z" fill="#38383E"/><path d="M80 82H320V300H80Z" fill="#DDE0DB"/><path d="M80 82H320L300 100H100Z" fill="#C3C6C0"/>';
  else s += '<path d="M60 300H340V346H60Z" fill="#38383E"/><path d="M70 62H94V300H70ZM306 62H330V300H306Z" fill="#45454C"/><path d="M60 62H340V84H60Z" fill="#38383E"/>';
  for (let i = 0; i < koepfe; i++) { const x = 104 + i * 54; s += `<g id="${id}-dock${i}"><rect x="${x}" y="44" width="30" height="30" rx="5" fill="#6B6B73"/><circle cx="${x + 15}" cy="59" r="7" fill="${[farbe, '#FFFFFF', '#E8702A', '#211A16'][i]}"/></g>`; }
  s += `<g id="${id}-bett"><path d="M106 0L132 -20H294L268 0Z" fill="#77777F"/><path d="M106 0H268V10H106Z" fill="#4A4A50"/><path d="M268 0L294 -20V-10L268 10Z" fill="#333338"/>
    <clipPath id="${id}-c"><rect id="${id}-clip" x="-60" y="0" width="120" height="0"/></clipPath><g transform="translate(200 -8)"><path d="${VASE}" fill="${farbe}" clip-path="url(#${id}-c)"/></g></g>`;
  s += `<g id="${id}-bruecke"><rect x="80" y="-7" width="240" height="12" fill="#8A8A92"/><g id="${id}-kopf"><rect x="-21" y="-22" width="42" height="40" rx="6" fill="#2A2A2E"/><rect x="-13" y="-14" width="26" height="10" rx="3" fill="${farbe}"/><path d="M-9 18H9L2 30H-2Z" fill="#B9BCB6"/></g></g>`;
  if (display) s += '<g transform="translate(130 300)"><rect x="0" y="0" width="140" height="74" rx="8" fill="#1D1F1D"/><g id="screen"></g></g>';
  return s;
}
function fahre(id, anteil, t, druckt) {
  const hoch = anteil * 100, bett = 180 + hoch, spitze = bett - 8 - hoch;
  $(id + '-bett').setAttribute('transform', `translate(0 ${bett})`);
  $(id + '-clip').setAttribute('y', -hoch); $(id + '-clip').setAttribute('height', hoch);
  const x = druckt ? 200 + Math.sin(t * 5.2) * (30 - 8 * anteil) : 118;
  $(id + '-bruecke').setAttribute('transform', `translate(0 ${druckt ? spitze - 30 : 116})`);
  $(id + '-kopf').setAttribute('transform', `translate(${x} 0)`);
}

/* Bühne */
const DAUER = [5, 4, 4, 8, 4.5], START = DAUER.map((_, i) => DAUER.slice(0, i).reduce((a, b) => a + b, 0)), GESAMT = START[4] + DAUER[4];

const bildchen = (name, extra = '') => `<image href="bilder/${name}.webp" width="725" height="926" ${extra}/>`;
const anzeige = ['ruhe', 'erkannt', 'einlegen'].map((n) => `<image id="ui-${n}" href="bilder/ui-${n}.webp" width="480" height="320" preserveAspectRatio="none"/>`).join('');
$('v-station').innerHTML = `${bildchen('station')}<g id="nfc" fill="none" stroke="var(--akzent)" stroke-width="7"></g><g id="rolle">${bildchen('spule')}</g>${bildchen('station-vorn')}<g transform="matrix(.4754 .1456 -.2875 .4322 172 620.8)">${anzeige}</g>`;
$('v-drucker').innerHTML = drucker('u1', 'box', FIL, 4, true) + `<g id="hand">${spule(0, 0, 34, 24)}</g>`;

function dock(s, p, gramm) {
  const u1 = s === 3 ? 'laeuft' : s === 4 ? 'wartet' : 'frei';
  const zeile = (y, name, art, wort) => `<rect x="14" y="${y}" width="372" height="40" rx="8" fill="var(--flaeche)"/>${form(art, 28, y + 20)}${txt(52, y + 26, name, 'font-size="16" font-weight="650" fill="var(--tinte)"')}${txt(372, y + 26, wort, 'font-size="14" text-anchor="end" fill="var(--matt)"')}`;
  let o = '<rect width="400" height="380" rx="8" fill="var(--grund)"/>';
  o += txt(14, 28, L('Drucker'), 'font-size="14" fill="var(--matt)"')
    + zeile(38, 'Snapmaker U1', u1, s === 3 ? Math.round(p * 100) + ' %' : s === 4 ? L('Platte voll') : L('frei'))
    + zeile(84, 'Bambu Lab', 'laeuft', '1:12 h') + zeile(130, 'Voron', 'frei', L('frei'));
  o += txt(14, 196, L('Spule'), 'font-size="14" fill="var(--matt)"') + '<rect x="14" y="206" width="372" height="66" rx="8" fill="var(--flaeche)"/>'
    + `<circle cx="46" cy="239" r="18" fill="${FIL}"/><circle cx="46" cy="239" r="6" fill="var(--flaeche)"/>`
    + txt(76, 232, L('PETG Blau'), 'font-size="16" font-weight="650" fill="var(--tinte)"') + txt(372, 232, gramm + ' g', 'font-size="18" font-weight="650" text-anchor="end" fill="var(--tinte)"')
    + txt(76, 254, L(s === 0 ? 'im Lager' : 'U1, Platz T1'), 'font-size="14" fill="var(--matt)"')
    + `<rect x="200" y="247" width="172" height="8" rx="4" fill="var(--spur)"/><rect x="200" y="247" width="${172 * gramm / 1000}" height="8" rx="4" fill="${FIL}"/>`;
  const stand = L(['', '', 'wartet auf den U1', 'druckt gerade', 'fertig, 42 g verbraucht'][s]);
  o += txt(14, 298, L('Warteschlange'), 'font-size="14" fill="var(--matt)"') + '<rect x="14" y="308" width="372" height="58" rx="8" fill="var(--flaeche)"/>';
  o += stand ? txt(28, 333, L('Vase, 1 Stück'), 'font-size="16" font-weight="650" fill="var(--tinte)"') + txt(28, 354, stand, 'font-size="14" fill="var(--matt)"')
    : txt(28, 343, L('Nichts geplant'), 'font-size="15" fill="var(--matt)"');
  $('v-dock').innerHTML = o;
}
function screen(s, p) {
  const t = (y, w, extra) => txt(70, y, w, `text-anchor="middle" ${extra}`);
  const knopf = (w) => `<rect x="22" y="44" width="96" height="22" rx="5" fill="var(--akzent)"/>${t(59, w, 'font-size="12" font-weight="650" fill="#fff"')}`;
  $('screen').innerHTML = s === 2 ? t(20, L('Nächster Auftrag'), 'font-size="11" fill="#B9BCB6"') + t(36, 'Vase', 'font-size="14" font-weight="650" fill="#fff"') + knopf(L('Starten'))
    : s === 3 ? t(24, Math.round(p * 100) + ' %', 'font-size="20" font-weight="650" fill="#fff"') + t(44, 'Vase · T1', 'font-size="11" fill="#B9BCB6"') + `<rect x="14" y="54" width="112" height="8" rx="4" fill="#45454C"/><rect x="14" y="54" width="${112 * p}" height="8" rx="4" fill="var(--akzent)"/>`
    : s === 4 ? t(28, L('Druck fertig'), 'font-size="14" font-weight="650" fill="#fff"') + knopf(L('Platte ist frei'))
    : t(34, L('Bereit'), 'font-size="16" font-weight="650" fill="#fff"') + t(54, L(s ? 'T1: PETG Blau' : 'T1 ist leer'), 'font-size="11" fill="#B9BCB6"');
}
function punkt(nr, p, rueck) {
  const i = $('l' + nr).firstElementChild, an = p > 0 && p < 1, q = (rueck ? 1 - p : p) * 100 + '%';
  i.style.opacity = an ? 1 : 0;
  const hochkant = matchMedia('(max-width:980px)').matches;
  i.style.left = hochkant ? '2px' : q; i.style.top = hochkant ? q : '-5px';
}

let zeit = 0, laeuft = !matchMedia('(prefers-reduced-motion: reduce)').matches, alt = '';
function zeichne(uhr) {
  let s = 4; while (zeit < START[s]) s--;
  const x = (zeit - START[s]) / DAUER[s];
  const p = s === 3 ? klemm(x / .95) : s === 4 ? 1 : 0;

  // Station: Spule senkt sich in die Mulde, NFC-Ringe am Turm; in Schritt 2 hebt sie ab
  const sinkt = s === 0 ? 1 - weich(x / .3) : 0, hebt = s === 1 ? weich((x - .1) / .25) : 0;
  const da = s === 0 || (s === 1 && x < .35);
  $('rolle').setAttribute('transform', `translate(${hebt * 200} ${-sinkt * 260 - hebt * 220})`);
  $('rolle').style.opacity = da ? Math.min(1 - hebt, s === 0 ? x / .08 : 1) : 0;
  $('nfc').innerHTML = s === 0 && x > .3 && x < .75 ? [0, 1, 2].map((i) => { const q = ((x - .3) * 4 + i / 3) % 1; return `<circle cx="469" cy="468" r="${40 + q * 190}" opacity="${1 - q}"/>`; }).join('') : '';
  const ui = s === 0 && x > .5 ? 'erkannt' : s === 1 && x < .8 ? (x < .1 ? 'erkannt' : 'einlegen') : 'ruhe';
  for (const n of ['ruhe', 'erkannt', 'einlegen']) $('ui-' + n).style.display = n === ui ? '' : 'none';

  // Spule wandert zum Drucker
  const q = s === 1 ? klemm((x - .35) / .45) : 0;
  $('hand').setAttribute('transform', `translate(${50 + 66 * weich(q)} ${40 + 24 * weich(q) - 30 * Math.sin(Math.PI * q)})`);
  $('hand').style.opacity = s === 1 && q > 0 && q < 1 ? 1 : 0;
  fahre('u1', s === 4 ? 1 - weich((x - .65) / .25) : p, uhr, s === 3 && x < .95);

  punkt(1, s === 0 ? klemm((x - .6) / .35) : s === 1 ? klemm((x - .6) / .35) : 0, false);
  punkt(2, s === 1 ? klemm((x - .55) / .4) : s === 2 ? klemm((x - .15) / .45) : s === 3 ? (x * 3) % 1 : s === 4 ? klemm((x - .3) / .4) : 0, s === 1 || s === 3 || s === 4);

  // Texte nur neu setzen, wenn sich etwas ändert
  const gramm = s === 0 ? (x > .85 ? 687 : 712) : s === 4 && x > .7 ? 645 : 687;
  const stand = [s, Math.round(p * 100), gramm].join();
  if (stand !== alt) {
    alt = stand; dock(s, p, gramm); screen(s, p);
    const an = [['station', 'dock'], ['dock', 'drucker'], ['dock', 'drucker'], ['drucker'], ['drucker', 'dock']][s];
    for (const n of ['station', 'dock', 'drucker']) $('o-' + n).classList.toggle('an', an.includes(n));
  }
  knoepfe.forEach((b, i) => { b.style.setProperty('--p', i === s ? (laeuft ? x * 100 : 100) + '%' : '0%'); b.setAttribute('aria-current', i === s ? 'step' : 'false'); });
}
const knoepfe = [...document.querySelectorAll('#schritte button')];
const halt = (an) => { laeuft = an; $('halt').textContent = L(an ? 'Anhalten' : 'Abspielen'); };
knoepfe.forEach((b, i) => b.addEventListener('click', () => { zeit = START[i] + DAUER[i] * (laeuft ? 0 : .8); zeichne(0); }));
$('halt').addEventListener('click', () => halt(!laeuft));
halt(laeuft);
if (!laeuft) zeit = START[3] + DAUER[3] * .6;

/* Flotte */
const FLOTTE = [
  ['fa', 'Snapmaker U1', 'Vier Köpfe, vier Farben', 'box', '#226CCC', 4, 'laeuft', 'druckt'],
  ['fb', 'Bambu Lab', 'Mit AMS und Kamera', 'box', '#2F7D45', 0, 'laeuft', 'druckt'],
  ['fc', 'Klipper und Voron', 'Über Moonraker, auch OctoPrint', 'offen', '#E8702A', 0, 'wartet', 'Platte voll'],
  ['fd', 'Anycubic', 'Mit ACE', 'offen', '#B5301C', 0, 'frei', 'frei'],
];
$('flotte').innerHTML = FLOTTE.map(([id, name, info, art, farbe, koepfe, z, wort]) => `<div class="kasten"><svg viewBox="0 0 400 380" aria-hidden="true">${drucker(id, art, farbe, koepfe)}</svg><h3>${L(name)}</h3><p>${L(info)}</p><span class="zustand"><svg viewBox="0 -7 13 14">${form(z, 0, 0)}</svg>${L(wort)}</span></div>`).join('');
const flotte = (t) => FLOTTE.forEach(([id, , , , , , z], i) => fahre(id, z === 'laeuft' ? ((t / (14 + i * 5) + i * .4) % 1) : z === 'wartet' ? 1 : 0, t + i, z === 'laeuft'));

/* Akzentfarbe wie in der App */
$('farben').innerHTML = ['lauch:#2F7D45', 'stahlblau:#3D5A80', 'paprika:#B5301C', 'petrol:#0E7490', 'violett:#7C3AED']
  .map((f, i) => { const [n, c] = f.split(':'); return `<button type="button" data-n="${n}" style="--f:${c}" aria-label="${n}" aria-pressed="${!i}"></button>`; }).join('');
$('farben').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; document.documentElement.dataset.akzent = b.dataset.n; for (const x of $('farben').children) x.setAttribute('aria-pressed', x === b); });

let vorher = 0, uhr = 0;
zeichne(0); flotte(3);
requestAnimationFrame(function takt(ms) {
  const d = Math.min(.1, (ms - vorher) / 1000); vorher = ms;
  if (laeuft) { uhr += d; zeit = (zeit + d) % GESAMT; zeichne(uhr); flotte(uhr + 3); }
  requestAnimationFrame(takt);
});

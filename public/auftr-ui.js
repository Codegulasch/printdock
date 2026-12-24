/* PrintDock – Aufträge: eine Liste für Bestellungen (Etsy), Anfragen (Druckportal), Shop-Bestellungen und eigene
   Produktionsaufträge – eine Zeile, ein Status. Die Druckplanung (#orders) bleibt als Detailansicht.
   Die Menüstruktur selbst baut menu-ui.js. Muss nach allen Modul-Oberflächen und vor nav-ui.js geladen werden. */

NAV_ICON.bag ??= NAV_ICON.orders;
{
  const DISSOLVE = ['orders', 'files', 'portal', 'sales', 'scad'];
  const all = new Map();
  for (const g of NAV_ALL) if (DISSOLVE.includes(g.g)) for (const v of g.v) all.set(v[0], v);
  const pos = NAV_ALL.findIndex((g) => DISSOLVE.includes(g.g));
  const sec = NAV_ALL[pos]?.sec; // Abschnitt nur, wenn der erste aufgelöste Bereich selbst einen hatte
  for (let i = NAV_ALL.length - 1; i >= 0; i -= 1) if (DISSOLVE.includes(NAV_ALL[i].g)) NAV_ALL.splice(i, 1);
  const anySource = () => on('sales') || (typeof ptOn === 'function' && ptOn());
  // [Ansicht, Bezeichnung, Modul, Abschnitt, Bedingung, Eltern-Reiter]
  const v = (k, label, sect, parent) => { const o = all.get(k); return o ? [o[0], label || o[1], o[2], parent ? null : sect, o[4], parent || undefined] : null; };
  const list = [
    ['eingang', 'Aufträge', null, null, () => on('orders') || anySource()],
    v('sales', 'Verkauf: Bestellungen', null, 'eingang'), v('pinbox', 'Druckportal: Anfragen', null, 'eingang'), v('pshop', 'Shop-Bestellungen', null, 'eingang'),
    v('orders'),
    v('parts', null, 'Bibliothek'), v('files', null, 'Bibliothek'), v('scad', null, 'Bibliothek'), v('scadedit', null, null, 'scad'),
    v('salescust', null, 'Verkauf'), v('salesinv', null, 'Verkauf'), v('salesstock', null, 'Verkauf'), v('salesbox', null, 'Verkauf'),
    ['einr', 'Einrichtung', null, null, anySource],
    ...['saleschan', 'salesmap', 'salesrules', 'salesset', 'pwartung', 'partikel', 'pversand', 'pmat', 'pprice', 'pmail', 'pgen', 'plegal', 'pset'].map((k) => v(k, null, null, 'einr')),
  ].filter(Boolean);
  // alle übrigen Seiten der aufgelösten Bereiche behalten (menu-ui.js ordnet sie ein)
  for (const [k, o] of all) if (!list.some((x) => x[0] === k)) list.push(o);
  NAV_ALL.splice(pos, 0, { g: 'auftr', l: 'Aufträge', icon: 'orders', sec, v: list });
}

// Seiten der Einrichtung, gruppiert für die Seitennavigation
const EINR_NAV = [
  ['Verkauf', [['saleschan', 'Kanäle', 'Etsy verbinden, abrufen'], ['salesmap', 'Artikel-Zuordnung', 'Was wird für welchen Artikel gedruckt'], ['salesrules', 'Regeln', 'Automatisch einplanen, anhalten, Lager'], ['salesset', 'Firma & Belege', 'Rechnungen, DATEV, DHL']]],
  ['Druckportal', [['eportal', 'Verbindung', 'Adresse, Schlüssel, Abruf'], ['pwartung', 'Wartungsmodus', 'Portal vorübergehend schließen'], ['partikel', 'Shop-Artikel', 'Artikel, Varianten, Bestand'], ['pversand', 'Versand & Zahlung', 'Versandstaffel, PayPal'], ['pmat', 'Materialien', 'Materialien und Farben'], ['pprice', 'Preise', 'Preisberechnung im Portal'], ['pmail', 'Mailtexte', 'E-Mails an Kunden'], ['pgen', 'Generator', 'Parametrische Teile im Portal'], ['plegal', 'Rechtliches', 'AGB, Widerruf, Anbieter'], ['pset', 'Portal-Einstellungen', 'Name, Grenzen, Formate']]],
];

function einrShell(inner) {
  const avail = new Set(viewsAvailable());
  const portalLink = S.app?.me?.role !== 'operator';
  const nav = EINR_NAV.map(([head, items]) => {
    const rows = items.filter(([k]) => avail.has(k) || (k === 'eportal' && portalLink)).map(([k, l, d]) => `<button class="sn-i" ${k === 'eportal' ? 'data-view="remote" data-anchor-to="portal"' : `data-view="${k}"`} aria-current="${S.view === k ? 'page' : 'false'}"><span><b>${esc(t(l))}</b><small>${esc(t(d))}</small></span></button>`).join('');
    return rows ? `<div class="nav-sec">${esc(t(head))}</div>${rows}` : '';
  }).join('');
  return `<div class="set-wrap">
    <aside class="set-nav"><div class="set-title"><h1>${NAV_ICON.gear}${t('Einrichtung')}</h1><span>${t('Kanäle, Verkauf und Druckportal')}</span></div><nav>${nav}</nav></aside>
    <div class="set-main">${inner}</div></div>`;
}

{
  // Einrichtungsseiten in die gemeinsame Seitennavigation setzen
  const kids = EINR_NAV.flatMap(([, items]) => items.map(([k]) => k)).filter((k) => k !== 'eportal');
  for (const k of kids) {
    const f = VIEW_FN[k];
    if (!f) continue;
    VIEW_FN[k] = (...a) => einrShell(f(...a));
  }
  VIEW_FN.einr = () => {
    const first = kids.find((k) => viewsAvailable().includes(k));
    if (first) { S.view = first; history.replaceState(null, '', `#${first}`); return VIEW_FN[first](); }
    return einrShell(`<div class="empty"><h3>${t('Noch nichts einzurichten')}</h3><p>${t('Schalte unter Einstellungen → Allgemein → Funktionen „Verkauf“ ein oder verbinde ein Druckportal (Einstellungen → Fernzugriff).')}</p></div>`);
  };
}

// ================================================================ Eingang

const EG_STATUS = {
  neu: ['Braucht dich', 'neu'], angebot: ['Wartet auf Kunde', 'angebot'], produktion: ['In Produktion', 'run'],
  versand: ['Versandbereit', 'ok'], erledigt: ['Erledigt', 'done'], storniert: ['Storniert', 'storno'],
};
const EG_FILTER = [
  ['offen', 'Offen', 'neu,angebot,produktion,versand'], ['neu', 'Braucht dich', 'neu'], ['angebot', 'Wartet auf Kunde', 'angebot'],
  ['produktion', 'In Produktion', 'produktion'], ['versand', 'Versandbereit', 'versand'], ['erledigt', 'Erledigt', 'erledigt,storniert'], ['alle', 'Alle', ''],
];
const egPill = (st) => { const [l, c] = EG_STATUS[st] || [st, '']; return `<span class="pill pt-st ${c}">${esc(t(l))}</span>`; };
const EG_SRC_ICON = { sales: '🛍', portal: '📨', shop: '🛒', pd: '🖨' };
Object.assign(S, { eg: null, egFilter: 'offen', egSrc: '', egQ: '' });

loaders.eingang = async () => {
  if (S.view !== 'eingang' && !S.eg) return;
  S.eg = await api('eingang').catch((err) => ({ items: [], counts: {}, sources: [], errors: [err.message] }));
};
// alle Quellen melden Änderungen über ihre eigenen Ereignisse → Eingang mitladen
for (const k of ['sales', 'pInbox', 'orders']) {
  const base = loaders[k];
  if (!base) continue;
  loaders[k] = async (...a) => { await base(...a); if (S.eg || S.view === 'eingang') await loaders.eingang(); };
}

{
  const base = badges;
  badges = function () {
    const b = base();
    const n = S.eg?.counts?.neu || 0;
    if (n) b.eingang = `<span class="badge">${n}</span>`;
    return b;
  };
}

function vEingang() {
  if (!S.eg) {
    loaders.eingang().then(render);
    return `<div class="page-head"><h1>${t('Aufträge')}</h1></div><div class="empty">${t('Lade …')}</div>`;
  }
  const want = EG_FILTER.find((f) => f[0] === S.egFilter)?.[2];
  const ws = want ? new Set(want.split(',')) : null;
  const q = S.egQ.trim().toLowerCase();
  const items = S.eg.items.filter((it) => (!ws || ws.has(it.status)) && (!S.egSrc || it.src === S.egSrc) && (!q || `${it.number} ${it.customer} ${it.items}`.toLowerCase().includes(q)));
  const c = S.eg.counts || {};
  const cnt = (f) => (f[0] === 'offen' ? c.offen : f[0] === 'alle' ? S.eg.items.length : f[2].split(',').reduce((a, s) => a + (c[s] || 0), 0)) || 0;
  const tabs = EG_FILTER.map((f) => `<button class="seg-tab" data-eg-filter="${f[0]}" aria-pressed="${S.egFilter === f[0]}">${esc(t(f[1]))}${f[0] !== 'erledigt' && f[0] !== 'alle' && cnt(f) ? `<span class="num">${cnt(f)}</span>` : ''}</button>`).join('');
  const srcs = S.eg.sources.length > 1 ? `<select class="in eg-srcsel" data-eg-srcsel aria-label="${esc(t('Quelle'))}">${[['', 'Alle Quellen'], ...S.eg.sources.map((x) => [x.id, x.label])].map(([k, l]) => `<option value="${k}" ${S.egSrc === k ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select>` : '';
  const late = S.eg.items.filter((it) => it.late && !['erledigt', 'storniert'].includes(it.status)).length;
  const kpi = (n, l, cls = '') => `<div class="kpi ${cls}"><b class="num">${n}</b><span>${esc(l)}</span></div>`;
  const parts = (it) => {
    const pr = it.production;
    if (!pr?.qty) return '<span class="meta">–</span>';
    const pct = Math.min(100, Math.round(((pr.done || 0) / pr.qty) * 100));
    return `<span class="eg-parts"><span class="eg-pbar ${pct >= 100 ? 'full' : ''}"><i style="width:${pct}%"></i></span><span class="num">${pr.done || 0}/${pr.qty}</span></span>`;
  };
  const rows = items.map((it) => `<tr class="${it.unseen ? 'eg-unseen' : ''} ${it.status === 'storniert' ? 'dim' : ''}" data-eg-open="${esc(it.key)}" tabindex="0" role="button">
      <td class="eg-nr">${esc(it.number)}</td>
      <td class="eg-main"><b>${esc(it.customer || '–')}</b><small>${esc(it.items || '')}</small></td>
      <td>${parts(it)}</td>
      <td class="num ${it.late ? 'eg-late' : ''}">${it.due ? dfmt(it.due) : '–'}</td>
      <td class="eg-src">${esc(t(it.srcLabel))}</td>
      <td>${egPill(it.status)}${it.next ? `<small class="eg-next">${esc(t(it.next))}</small>` : ''}${it.production && it.src !== 'pd' ? `<button class="lnk eg-next" data-eg-prod="${esc(it.production.id)}">${t('Auftrag {n}', { n: esc(it.production.nr || '') })}</button>` : ''}</td>
      <td class="num eg-sum">${it.total != null ? money(it.total) : '–'}</td>
    </tr>`).join('');
  const sync = on('sales') ? `<button class="b b-sm" data-eg-act="sync">${t('Jetzt abrufen')}</button>` : '';
  const plan = on('orders') ? `<button class="b b-sm" data-view="orders">${t('Druckplanung')}</button><button class="b b-sm b-go" data-act="oEdit">${ICON.plus}${t('Neuer Auftrag')}</button>` : '';
  return `<div class="page-head"><h1>${t('Aufträge')}</h1><div class="vh-act">${sync}${plan}</div></div>
    ${(S.eg.errors || []).map((e) => `<div class="ps-low"><b aria-hidden="true">!</b><span>${esc(e)}</span></div>`).join('')}
    <div class="kpis">${kpi(c.offen || 0, t('offen'))}${kpi(c.produktion || 0, t('in Produktion'))}${kpi(late, t('überfällig'), late ? 'bad' : '')}${kpi(c.versand || 0, t('versandbereit'))}</div>
    <section class="panel eg-panel">
      <div class="panel-bar"><div class="seg-tabs" role="group" aria-label="${esc(t('Auswahl'))}">${tabs}</div><span class="grow"></span>${srcs}<input class="in eg-q" type="search" placeholder="${esc(t('Auftrag, Kunde, Datei'))}" value="${esc(S.egQ)}" data-eg-q aria-label="${esc(t('Suchen'))}"></div>
      ${items.length ? `<div class="tbl-wrap"><table class="tbl eg-tbl"><thead><tr><th>${t('Nr.')}</th><th>${t('Kunde und Inhalt')}</th><th>${t('Teile')}</th><th>${t('Fällig')}</th><th>${t('Quelle')}</th><th>${t('Status')}</th><th class="num">${t('Betrag')}</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="empty"><h3>${S.eg.items.length ? t('Nichts in dieser Auswahl') : t('Noch keine Aufträge')}</h3>${S.eg.items.length ? '' : `<p>${t('Lege einen Auftrag an, verbinde Etsy unter Einstellungen → Verkauf → Kanäle oder ein Druckportal unter Webseiten → Verbindung.')}</p>`}</div>`}
    </section>`;
}

/** Produktionsauftrag im gewohnten Dialog öffnen */
async function egOpenProd(id) {
  if (!S.orders?.some((o) => o.id === id)) await loaders.orders().catch(() => {});
  const o = (S.orders || []).find((x) => x.id === id);
  if (o) orderDialog(o); else toast(t('Auftrag nicht gefunden'), true);
}

/** Bestellung dort öffnen, wo sie bearbeitet wird */
async function egOpen(key) {
  const [src, ref] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (src === 'sales') {
    const list = await run(() => api('sales/orders'));
    const o = (list || []).find((x) => x.id === ref);
    if (o && typeof slOrderDialog === 'function') { S.slOrders = list; slOrderDialog(o); } else toast(t('Bestellung nicht gefunden'), true);
    return;
  }
  if (src === 'pd') return egOpenProd(ref);
  if (src === 'portal' && typeof ptOpen === 'function') { setView('pinbox'); return ptOpen(ref); }
  if (src === 'shop') {
    setView('pshop');
    const tryOpen = async (n) => {
      const o = (S.psOrders?.orders || []).find((x) => String(x.id) === String(ref));
      if (o && typeof psOrderDialog === 'function') return psOrderDialog(o);
      if (n > 0) setTimeout(() => tryOpen(n - 1), 400);
    };
    tryOpen(10);
  }
}

VIEW_FN.eingang = vEingang;

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-eg-filter],[data-eg-src],[data-eg-prod],[data-eg-open],[data-eg-act]');
  if (!el) return;
  const ds = el.dataset;
  if (ds.egFilter) { S.egFilter = ds.egFilter; return render(); }
  if (ds.egSrc !== undefined) { S.egSrc = ds.egSrc; return render(); }
  if (ds.egProd) { e.preventDefault(); return egOpenProd(ds.egProd); }
  if (ds.egOpen) { e.preventDefault(); return egOpen(ds.egOpen); }
  if (ds.egAct === 'sync') {
    el.disabled = true;
    await run(() => api('sales/sync', { method: 'POST' }));
    S.eg = await api('eingang?refresh=1').catch(() => S.eg);
    el.disabled = false;
    render();
  }
});
let egQTimer;
document.addEventListener('input', (e) => {
  if (!e.target.matches('[data-eg-q]')) return;
  S.egQ = e.target.value;
  clearTimeout(egQTimer);
  egQTimer = setTimeout(() => { const pos = e.target.selectionStart; render(); const ni = $('[data-eg-q]'); if (ni) { ni.focus(); ni.setSelectionRange(pos, pos); } }, 200);
});
document.addEventListener('change', (e) => { if (e.target.matches('[data-eg-srcsel]')) { S.egSrc = e.target.value; render(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('[data-eg-open]')) e.target.click(); });

// Sprung zu einem Abschnitt der Zielseite (z. B. Einrichtung → Verbindung → Fernzugriff, Abschnitt Druckportal)
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-anchor-to]');
  if (!el || !el.dataset.view) return;
  setTimeout(() => document.getElementById(el.dataset.anchorTo)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
});

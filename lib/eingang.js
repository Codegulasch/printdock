// Eingang (Aufträge → Eingang): alle Bestellungen und Anfragen an einer Stelle – Verkaufskanäle (Etsy …), Anfragen aus dem
// Druckportal und Bestellungen aus dem Portal-Shop. Jede Quelle behält ihre eigene Detailansicht;
// hier werden sie nur einheitlich beschrieben (Status, Kunde, Betrag, nächster Schritt).
//
// Status für alle gleich:
//   neu          braucht dich (neue Anfrage, neue Bestellung, Artikel zuordnen, Kunde hat geantwortet)
//   angebot      wartet auf den Kunden (Angebot verschickt, Überweisung offen)
//   produktion   wird gedruckt
//   versand      fertig, wartet auf den Versand
//   erledigt     versendet, abgeholt, abgeschlossen
//   storniert    storniert, abgelehnt, abgelaufen

const SALES = { neu: 'neu', zuordnen: 'neu', angehalten: 'neu', produktion: 'produktion', versandbereit: 'versand', versendet: 'erledigt', storniert: 'storniert' };
const SALES_NEXT = { neu: 'Auftrag anlegen', zuordnen: 'Artikel verknüpfen', angehalten: 'Angehalten – prüfen', produktion: '', versandbereit: 'Versenden', versendet: '', storniert: '' };
const PORTAL = { angefragt: 'neu', angebot: 'angebot', bestaetigt: 'produktion', im_druck: 'produktion', versendet: 'erledigt', abgeschlossen: 'erledigt', storniert: 'storniert' };
const SHOP = { offen: 'angebot', bezahlt: 'versand', versendet: 'erledigt', abgeholt: 'erledigt', storniert: 'storniert', abgelaufen: 'storniert' };

const sum = (items) => (items || []).map((it) => `${it.qty || 1}× ${it.title || it.name || it.filename || ''}`.trim()).filter(Boolean).slice(0, 4).join(', ');

function fromSales(o) {
  return {
    // Portal-Shop und Auftragsdruck bleiben als eigene Quelle erkennbar, auch wenn sie als Verkauf laufen
    key: `sales:${o.id}`, src: o.channel === 'shop' || o.channel === 'portal' ? o.channel : 'sales', srcLabel: o.channel === 'shop' ? 'Portal-Shop' : o.channel === 'portal' ? 'Druckportal' : o.channelLabel || o.channel, ref: o.id,
    number: o.number, at: o.createdAt, customer: o.buyer?.name || '', customerId: o.customerId || null,
    total: Number(o.total) || 0, currency: o.currency || 'EUR', items: sum(o.items),
    status: SALES[o.status] || 'neu', detail: o.status, next: o.status === 'zuordnen' && o.channel === 'shop' ? 'Druck festlegen' : SALES_NEXT[o.status] || '',
    unseen: Boolean(!o.seen && ['neu', 'zuordnen'].includes(o.status)), late: Boolean(o.late),
    production: o.production ? { id: o.production.id, nr: o.production.nr } : null,
  };
}

function fromPortal(o) {
  const st = PORTAL[o.status] || 'neu';
  let next = '';
  if (o.status === 'angefragt') next = 'Angebot schreiben';
  else if (o.status === 'bestaetigt' && !o.pd) next = 'In PrintDock übernehmen';
  else if (o.kunde?.event === 'nachricht' && o.unseen) next = 'Nachricht lesen';
  const answered = o.unseen && ['angenommen', 'abgelehnt', 'nachricht'].includes(o.kunde?.event);
  const offer = o.offer?.price != null ? Number(o.offer.price) + Number(o.offer.shipping || 0) : null;
  return {
    key: `portal:${o.id}`, src: 'portal', srcLabel: 'Druckportal', ref: o.id,
    number: o.number, at: o.created_at, customer: o.customer?.name || o.customer?.company || '', customerId: null,
    total: offer, currency: 'EUR', items: sum(o.items),
    status: answered || next === 'In PrintDock übernehmen' ? 'neu' : st, detail: o.status, next,
    unseen: Boolean(o.unseen), late: false,
    production: o.pd ? { id: o.pd.id, nr: o.pd.number } : null,
    event: o.kunde?.event || null,
    buyer: { name: o.customer?.name || '', email: o.customer?.email || '', company: o.customer?.company || '', phone: o.customer?.phone || '' },
  };
}

function fromShop(o) {
  return {
    key: `shop:${o.id}`, src: 'shop', srcLabel: 'Portal-Shop', ref: o.id,
    number: o.number, at: o.created_at, customer: o.customer?.name || o.ship_name || '', customerId: null,
    total: Number(o.total) || 0, currency: 'EUR', items: sum(o.items),
    status: SHOP[o.status] || 'neu', detail: o.status, next: o.status === 'bezahlt' ? 'Versenden' : '',
    unseen: Boolean(o.unseen), late: false, production: null,
    buyer: { name: o.customer?.name || o.ship_name || '', email: o.customer?.email || '', company: o.customer?.company || '', phone: o.customer?.phone || '' },
  };
}

// Eigene Produktionsaufträge (ohne Bestellung dahinter) stehen in derselben Liste – eine Zeile, ein Status
const PROD = { offen: 'neu', geplant: 'produktion', 'läuft': 'produktion', nachbearbeitung: 'produktion', fertig: 'erledigt', abgeschlossen: 'erledigt' };
const PROD_NEXT = { offen: 'Einplanen', nachbearbeitung: 'Nachbearbeiten' };
function fromProduction(o) {
  const items = (o.positions || []).map((p) => ({ qty: p.qty, title: p.file?.name || p.name || '' }));
  return {
    key: `pd:${o.id}`, src: 'pd', srcLabel: 'Eigener Auftrag', ref: o.id,
    number: o.nr, at: o.createdAt, customer: o.customer || o.title || '', customerId: null,
    total: null, currency: 'EUR', items: [o.customer ? o.title : '', sum(items)].filter(Boolean).join(' · '), // ohne Kunde steht der Titel schon vorn
    status: PROD[o.status] || 'neu', detail: o.status, next: PROD_NEXT[o.status] || '',
    unseen: false, late: Boolean(o.late), due: o.due || null, archived: Boolean(o.archived),
    production: { id: o.id, nr: o.nr, status: o.status, done: o.done, qty: o.qty },
  };
}

/**
 * Gemeinsame Liste. ctx: { sales, portal, production, salesOn, portalOn, ordersOn }
 * → { items, counts: { neu, angebot, produktion, versand, offen }, sources: [{ id, label, n }], errors }
 */
async function build(ctx, { refresh = false } = {}) {
  const items = [];
  const errors = [];
  // Bestellungen, die schon als Verkauf laufen (Portal-Shop, Auftragsdruck ab „bestätigt“), nur einmal zeigen
  const taken = new Set();
  if (ctx.salesOn) {
    for (const o of ctx.sales.orders()) {
      items.push(fromSales(o));
      if (o.channel === 'shop' || o.channel === 'portal') taken.add(`${o.channel}:${o.extId}`);
    }
  }
  if (ctx.portalOn) {
    try {
      const r = await ctx.portal.list(refresh);
      for (const o of r.orders || []) if (!taken.has(`portal:${o.id}`)) items.push(fromPortal(o));
    } catch (err) { errors.push(`Druckportal: ${err.message}`); }
    try {
      if (refresh || !ctx.portal.shop.at) await ctx.portal.refreshShop?.(false);
      if (ctx.portal.shop.supported) for (const o of ctx.portal.shop.orders || []) if (!taken.has(`shop:${o.id}`)) items.push(fromShop(o));
    } catch (err) { errors.push(`Portal-Shop: ${err.message}`); }
  }
  // Produktionsaufträge: an Bestellungen den Fortschritt hängen, eigene Aufträge als eigene Zeile
  if (ctx.ordersOn && ctx.production) {
    const prod = new Map(ctx.production.orders().map((o) => [o.id, o]));
    for (const it of items) {
      const p = it.production && prod.get(it.production.id);
      if (!p) continue;
      Object.assign(it.production, { status: p.status, done: p.done, qty: p.qty });
      prod.delete(p.id);
    }
    for (const o of prod.values()) items.push(fromProduction(o));
  }
  // Kunden zusammenführen: Portal-Kunden landen im gemeinsamen Kundenstamm (ab „bestätigt“ bzw. „bezahlt“)
  if (ctx.salesOn && ctx.sales.linkExternal) ctx.sales.linkExternal(items);
  items.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const counts = { neu: 0, angebot: 0, produktion: 0, versand: 0, offen: 0 };
  for (const it of items) {
    if (it.status in counts) counts[it.status] += 1;
    if (['neu', 'angebot', 'produktion', 'versand'].includes(it.status)) counts.offen += 1;
  }
  const srcs = new Map();
  for (const it of items) { const s = srcs.get(it.src) || { id: it.src, label: it.srcLabel, n: 0 }; s.n += 1; srcs.set(it.src, s); }
  return { items, counts, sources: [...srcs.values()], errors, at: new Date().toISOString() };
}

module.exports = { build, fromSales, fromPortal, fromShop, fromProduction };

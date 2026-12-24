/* PrintDock – Verkauf: Bestellungen aus Verkaufskanälen (Etsy, später eBay, Shopify …).
   Bestellung → Artikel zuordnen (Teil/Datei, auch Sets) → Auftrag → versandbereit → Versenden mit Sendungsnummer.
   Kanäle sind einzeln an- und abschaltbar; das ganze Modul unter Einstellungen → Allgemein → Funktionen. */

NAV_ICON.bag = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>';

{
  let i = NAV_ALL.findIndex((g) => g.g === 'portal');
  if (i < 0) i = NAV_ALL.findIndex((g) => g.g === 'orders');
  NAV_ALL.splice(i + 1, 0, { g: 'sales', l: 'Verkauf', icon: 'bag', v: [
    ['sales', 'Bestellungen', 'sales'],
    ['articles', 'Artikel', 'sales'],
    ['salesinv', 'Rechnungen', 'sales'],
    ['salescust', 'Kunden', 'sales'],
    ['salesstock', 'Lager', 'sales'],
    ['salesmap', 'Artikel-Zuordnung', 'sales'],
    ['salesrules', 'Regeln', 'sales'],
    ['saleschan', 'Kanäle', 'sales'],
    ['salesset', 'Firma & Belege', 'sales'],
  ] });
}
if (typeof MODULE_INFO !== 'undefined' && !MODULE_INFO.some((m) => m[0] === 'sales')) {
  MODULE_INFO.splice(MODULE_INFO.findIndex((m) => m[0] === 'demo'), 0, ['sales', 'Verkauf', 'Bestellungen aus Etsy (weitere Kanäle folgen) in einem Eingang: Artikel zuordnen, Auftrag automatisch anlegen, Versand zurückmelden – mit GoBD-Rechnungen, Lieferschein, Kunden, Lager, Regeln und DHL-Etiketten.', ['orders']]);
  MODULE_GROUPS.find((g) => g[0] === 'Produktion')?.[1].push('sales');
}

Object.assign(S, { sales: null, slOrders: null, slArticles: null, slFilter: 'offen', slBusy: false });

loaders.sales = async () => {
  if (!on('sales')) return;
  [S.sales, S.slOrders] = await Promise.all([api('sales'), api('sales/orders')]);
  if (S.view === 'salesmap' || S.slArticles) S.slArticles = await api('sales/articles');
};

// Menü: neue Bestellungen und Versandbereites
{
  const base = badges;
  badges = function () {
    const b = base();
    const c = S.sales?.counts;
    // eine Zahl je Seite: neue Bestellungen, sonst Versandbereites; Zuordnen nur, wenn nichts Neues (sonst doppelt in der Seitenleiste)
    if (c?.unseen) b.sales = `<span class="badge pt-badge">${c.unseen}</span>`;
    else if (c?.versandbereit) b.sales = `<span class="badge">${c.versandbereit}</span>`;
    if (c?.zuordnen && !c?.unseen) b.articles = `<span class="badge pt-badge">${c.zuordnen}</span>`;
    return b;
  };
}

const SL_STATUS = {
  neu: ['Neu', 'neu'],
  zuordnen: ['Zuordnen', 'pause'],
  angehalten: ['Angehalten', 'pause'],
  produktion: ['In Produktion', 'run'],
  versandbereit: ['Versandbereit', 'ok'],
  versendet: ['Versendet', 'done'],
  storniert: ['Storniert', 'storno'],
};
const SL_FILTER = [
  ['offen', 'Offen', 'neu,zuordnen,angehalten,produktion,versandbereit'],
  ['zuordnen', 'Zuordnen', 'zuordnen'],
  ['produktion', 'In Produktion', 'produktion'],
  ['versandbereit', 'Versandbereit', 'versandbereit'],
  ['versendet', 'Versendet', 'versendet'],
  ['alle', 'Alle', ''],
];
const slPill = (o) => { const [l, c] = SL_STATUS[o.status] || [o.status, '']; return `<span class="pill pt-st ${c}">${esc(t(l))}</span>`; };
const slMoney = (v, cur) => Number(v || 0).toLocaleString(LOC, { style: 'currency', currency: cur || 'EUR' });
const slItems = (o) => (o.items || []).map((it) => `${it.qty} × ${it.title}${it.variant ? ` (${it.variant})` : ''}`).join(', ');
const slChannels = () => S.sales?.channels || [];
const slConnected = () => slChannels().some((c) => c.enabled && c.connected);
const slCh = (id) => slChannels().find((c) => c.id === id);
const slRedirect = (id) => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}api/sales/channels/${id}/callback`;

function slHead(title, extra = '') {
  return `<div class="bar-row"><h2>${esc(title)}</h2><span style="flex:1"></span>${extra}</div>`;
}

// ================================================================ Bestellungen

function vSales() {
  const title = t('Bestellungen');
  if (!S.slOrders) return `${slHead(title)}<div class="empty">${t('Lade …')}</div>`;
  if (!slConnected() && !S.slOrders.length) {
    return `${slHead(title)}<div class="empty"><h3>${t('Noch kein Verkaufskanal verbunden')}</h3><p>${t('Verbinde deinen Etsy-Shop – dann landen neue Bestellungen hier, und PrintDock legt daraus Aufträge an.')}</p><a class="b b-go" href="#saleschan" data-view="saleschan">${t('Kanäle einrichten')}</a></div>`;
  }
  const all = S.slOrders;
  const f = SL_FILTER.find((x) => x[0] === S.slFilter) || SL_FILTER[0];
  const want = f[2] ? f[2].split(',') : null;
  const list = all.filter((o) => !want || want.includes(o.status));
  const cnt = (st) => all.filter((o) => st.split(',').includes(o.status)).length;
  const chips = SL_FILTER.map(([k, l, st]) => { const n = st && !['versendet'].includes(k) ? cnt(st) : 0; return `<button class="chip" data-sl-filter="${k}" aria-pressed="${S.slFilter === k}">${esc(t(l))}${n ? ` <b>${n}</b>` : ''}</button>`; }).join('');
  const rows = list.map((o) => {
    let act = '';
    if (o.status === 'zuordnen') act = `<a class="b b-sm" href="#articles" data-view="articles">${t('Verknüpfen')}</a>`;
    else if (o.status === 'angehalten') act = `<button class="b b-sm" data-sl-hold="${o.id}:0">${t('Weiter')}</button>`;
    else if (o.status === 'neu' && o.inStock) act = `<button class="b b-sm" data-sl-stock="${o.id}:1">${t('Aus dem Lager')}</button><button class="b b-sm b-go" data-sl-prod="${o.id}">${t('Drucken')}</button>`;
    else if (o.status === 'neu') act = `<button class="b b-sm b-go" data-sl-prod="${o.id}">${t('Auftrag anlegen')}</button>`;
    else if (o.status === 'produktion') act = `<a class="b b-sm" href="#orders" data-view="orders">${esc(o.production?.nr || '')} · ${o.production?.done || 0}/${o.production?.qty || 0}</a>`;
    else if (o.status === 'versandbereit') act = `<button class="b b-sm b-go" data-sl-ship="${o.id}">${t('Versenden')}</button>`;
    const sub = o.status === 'versendet' && o.tracking?.code ? `${esc(o.tracking.code)}` : o.shipBy && !['versendet', 'storniert'].includes(o.status) ? `${t('Versand bis {d}', { d: dfmt(o.shipBy) })}` : '';
    return `<div class="row sl-orow ${o.unseen ? 'pt-unseen pt-ev-ok' : ''} ${o.status === 'storniert' ? 'dim' : ''}" data-sl-open="${o.id}" tabindex="0" role="button">
      <div><span class="lbl">${t('Nr')}</span><b class="vl ps-nr">${esc(o.number)}</b><div class="meta">${esc(o.channelLabel)} · ${tfmt(o.createdAt)}</div></div>
      <div class="c-main"><b>${esc(o.buyer?.name || '–')}</b>${(o.tags || []).map((g) => ` <span class="pill sl-tag">${esc(g)}</span>`).join('')}${o.invoice ? ` <span class="meta" title="${esc(t('Rechnung'))}">🧾 ${esc(o.invoice.number)}</span>` : ''}<div class="meta">${esc(slItems(o))}</div>${o.note ? `<div class="meta">✉ ${esc(o.note.slice(0, 90))}${o.note.length > 90 ? '…' : ''}</div>` : ''}</div>
      <div><span class="lbl">${t('Betrag')}</span><b>${slMoney(o.total, o.currency)}</b></div>
      <div><span class="lbl">${t('Status')}</span>${slPill(o)}<div class="meta ${o.late ? 'warn' : ''}">${o.late ? '⚠ ' : ''}${sub}</div></div>
      <div class="acts">${act}</div>
    </div>`;
  }).join('');
  const errs = slChannels().filter((c) => c.enabled && c.state?.lastError);
  const ready = all.filter((o) => o.status === 'versandbereit');
  const unseen = all.filter((o) => o.unseen).length;
  return `${slHead(title, `${ready.length ? `<button class="b b-sm" data-sl-act="packlist">${t('Packzettel (versandbereit)')}</button>` : ''}${unseen ? `<button class="b b-sm" data-sl-act="seenAll">${ICON.check}${t('Alle als gesehen markieren')}</button>` : ''}<button class="b b-sm" data-sl-act="sync" ${S.slBusy ? 'disabled' : ''}>${S.slBusy ? t('Hole …') : t('Jetzt abrufen')}</button>`)}
    ${errs.map((c) => `<div class="ps-low"><b aria-hidden="true">!</b><span><b>${esc(c.label)}:</b> ${esc(t(c.state.lastError))} <a href="#saleschan" data-view="saleschan">${t('Kanäle …')}</a></span></div>`).join('')}
    <div class="chips pt-chips">${chips}</div>
    <div class="list">${list.length ? `<div class="row sl-orow head"><div>${t('Nr')}</div><div>${t('Kunde und Artikel')}</div><div>${t('Betrag')}</div><div>${t('Status')}</div><div></div></div>${rows}`
      : `<div class="empty"><h3>${t('Keine Bestellungen')}</h3><p>${S.slFilter === 'offen' ? t('Gerade ist nichts offen. Neue Bestellungen meldet PrintDock über deine Benachrichtigungen.') : t('In dieser Auswahl gibt es nichts.')}</p></div>`}</div>`;
}

function slOrderDialog(o) {
  const b = o.buyer || {};
  const items = (o.items || []).map((it) => `<tr><td>${it.qty} ×</td><td>${esc(it.title)}${it.variant ? ` <span class="meta">(${esc(it.variant)})</span>` : ''}${it.personalization ? `<div class="meta">✎ ${esc(it.personalization)}</div>` : ''}${it.mapped ? '' : ` <span class="pill pause">${t('nicht zugeordnet')}</span>`}</td><td class="num">${slMoney(it.price * it.qty, o.currency)}</td></tr>`).join('');
  const log = (o.log || []).slice().reverse().map((l) => `<li><span class="meta">${tfmt(l.at)}</span> ${esc(l.text)}</li>`).join('');
  const btns = [];
  if (o.status === 'neu') btns.push(`<button type="button" class="b" data-sl-stock="${o.id}:1">${t('Aus dem Lager')}</button><button type="button" class="b b-go" data-sl-prod="${o.id}">${t('Auftrag anlegen')}</button>`);
  if (o.status === 'zuordnen') btns.push(`<button type="button" class="b" data-sl-stock="${o.id}:1">${t('Aus dem Lager')}</button><a class="b b-go" href="#articles" data-view="articles" data-close>${t('Verknüpfen')}</a>`);
  if (o.status === 'versandbereit') {
    if (o.fromStock) btns.push(`<button type="button" class="b" data-sl-stock="${o.id}:0">${t('Doch drucken')}</button>`);
    btns.push(`<button type="button" class="b b-go" data-sl-ship="${o.id}">${t('Versenden')}</button>`);
  }
  if (o.production && ['versendet', 'storniert'].includes(o.status) === false) btns.unshift(`<a class="b" href="#orders" data-view="orders" data-close>${t('Auftrag {nr}', { nr: esc(o.production.nr) })}</a>`);
  if (o.productionOrderId && !o.production) btns.unshift(`<button type="button" class="b" data-sl-unlink="${o.id}">${t('Verbindung zum gelöschten Auftrag lösen')}</button>`);
  if (['versendet', 'storniert'].includes(o.status)) btns.push(`<button type="button" class="x del" data-sl-del="${o.id}" title="${esc(t('Aus der Liste entfernen'))}">${ICON.trash}</button>`);
  if (['neu', 'zuordnen'].includes(o.status)) btns.unshift(`<button type="button" class="b" data-sl-hold="${o.id}:1">${t('Anhalten')}</button>`);
  if (o.status === 'angehalten') btns.unshift(`<button type="button" class="b b-go" data-sl-hold="${o.id}:0">${t('Weiter')}</button>`);
  // Belege
  const docs = [];
  if (o.invoice) docs.push(`<a class="b b-sm" href="api/sales/invoices/${esc(o.invoice.id)}/pdf" target="_blank" rel="noopener">🧾 ${t('Rechnung {nr}', { nr: esc(o.invoice.number) })}</a>`);
  else if (o.invoiceDraft) docs.push(`<button type="button" class="b b-sm" data-sl-invedit="${esc(o.invoiceDraft)}">🧾 ${t('Rechnungsentwurf')}</button>`);
  else if (o.status !== 'storniert') docs.push(`<button type="button" class="b b-sm" data-sl-inv="${o.id}">🧾 ${t('Rechnung erstellen')}</button>`);
  docs.push(`<a class="b b-sm" href="api/sales/orders/${esc(o.id)}/delivery" target="_blank" rel="noopener">${t('Lieferschein')}</a>`);
  if (o.label) docs.push(`<a class="b b-sm" href="api/sales/orders/${esc(o.id)}/label" target="_blank" rel="noopener">📦 ${t('DHL-Etikett')} ${esc(o.label.shipmentNo)}${o.label.sandbox ? ' (Sandbox)' : ''}</a>${o.status !== 'versendet' ? `<button type="button" class="x" data-sl-labeldel="${o.id}" title="${esc(t('Etikett stornieren'))}">✕</button>` : ''}`);
  else if (S.sales?.dhl?.ready && !['versendet', 'storniert'].includes(o.status)) docs.push(`<button type="button" class="b b-sm" data-sl-label="${o.id}">📦 ${t('DHL-Etikett')}</button>`);
  const addr = [b.street, b.street2, `${b.zip || ''} ${b.city || ''}`.trim(), b.state, b.country].filter(Boolean).map(esc).join('<br>');
  openDialog(`<div class="dlg ps-odlg">
    <h2>${esc(o.channelLabel)} ${esc(o.number)} ${slPill(o)}</h2>
    <div class="two">
      <div><b>${esc(b.name || '')}</b>${b.email ? `<br><a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : ''}<br>${addr}</div>
      <div><span class="meta">${t('Bestellt')}</span> ${tfmt(o.createdAt)}${o.shipBy ? `<br><span class="meta">${t('Versand bis')}</span> <b class="${o.late ? 'warn' : ''}">${dfmt(o.shipBy)}</b>` : ''}${o.production ? `<br><span class="meta">${t('Auftrag')}</span> ${esc(o.production.nr)} · ${o.production.done}/${o.production.qty}` : ''}${o.tracking ? `<br><span class="meta">${t('Sendungsnummer')}</span> <b>${esc(o.tracking.code || '–')}</b> <span class="meta">${esc(slCarrierName(o.channel, o.tracking.carrier))}</span>` : ''}</div>
    </div>
    <table class="ps-items">${items}<tr><td></td><td>${t('Versand')}</td><td class="num">${slMoney(o.shipping, o.currency)}</td></tr><tr class="sum"><td></td><td>${t('Gesamt')}</td><td class="num">${slMoney(o.total, o.currency)}</td></tr></table>
    ${o.note ? `<p class="ps-note">✉ ${esc(o.note)}</p>` : ''}
    ${o.gift ? `<p class="ps-note">🎁 ${t('Geschenk')}${o.giftMessage ? `: ${esc(o.giftMessage)}` : ''}</p>` : ''}
    ${(o.tags || []).length ? `<p>${o.tags.map((g) => `<span class="pill sl-tag">${esc(g)}</span>`).join(' ')}</p>` : ''}
    <div class="sl-docs">${docs.join('')}</div>
    ${typeof slScadSection === 'function' ? slScadSection(o) : ''}
    ${typeof slBoxSection === 'function' ? slBoxSection(o) : ''}
    ${log ? `<details><summary>${t('Verlauf')}</summary><ul class="ps-log">${log}</ul></details>` : ''}
    <div class="dlg-actions">${o.url ? `<a class="b" href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.channelLabel)} ↗</a>` : ''}<span style="flex:1"></span>${btns.join('')}<button class="b" type="button" data-close>${t('Schließen')}</button></div></div>`, { wide: true });
  if (o.unseen) api(`sales/orders/${o.id}/seen`, { method: 'POST' }).then(() => reload('sales')).catch(() => {});
}

function slCarrierName(ch, v) {
  return slCh(ch)?.carriers?.find((c) => c.value === v)?.label || v || '';
}

function slShipDialog(o) {
  const ch = slCh(o.channel);
  const carriers = ch?.carriers || [{ value: 'other', label: 'Anderer' }];
  let last = 'dhl-germany';
  try { last = localStorage.getItem('pd-sl-carrier') || last; } catch {}
  if (o.label) last = o.label.product === 'V53WPAK' ? 'dhl' : 'dhl-germany';
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('{nr} versenden', { nr: esc(o.number) })}</h2>
    <p class="meta">${esc(o.buyer?.name || '')} · ${esc(slItems(o))}</p>
    <label>${t('Versanddienstleister')}<select name="carrier">${carriers.map((c) => `<option value="${esc(c.value)}" ${c.value === last ? 'selected' : ''}>${esc(t(c.label))}</option>`).join('')}</select></label>
    <label>${t('Sendungsnummer')}<input name="code" autocomplete="off" autofocus value="${esc(o.label && !o.label.sandbox ? o.label.shipmentNo : '')}"></label>
    ${o.label?.sandbox ? `<p class="meta">${t('Das DHL-Etikett stammt aus der Sandbox und ist nicht gültig – Sendungsnummer wird nicht übernommen.')}</p>` : ''}
    <label class="check"><input type="checkbox" name="push" ${ch?.connected ? 'checked' : 'disabled'}> ${t('An {ch} melden (Käufer bekommt die Versandmail)', { ch: esc(o.channelLabel) })}</label>
    <p class="meta">${t('Ohne Haken wird die Bestellung nur in PrintDock als versendet markiert – z. B. wenn du sie schon bei {ch} abgeschlossen hast.', { ch: esc(o.channelLabel) })}</p>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Versendet')}</button></div></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      try { localStorage.setItem('pd-sl-carrier', f.carrier.value); } catch {}
      await api(`sales/orders/${o.id}/ship`, { method: 'POST', body: { carrier: f.carrier.value, code: f.code.value.trim(), push: f.push.checked } });
      toast(t('Als versendet gespeichert'));
      d.close();
      $$('#dialogs dialog').forEach((x) => x.close());
      reload('sales', 'orders');
    } catch (err) { formError(d, err.message); }
  });
}

function slLabelDialog(o) {
  const k = S.sales?.dhl || {};
  const de = String(o.buyer?.country || 'DE').toUpperCase() === 'DE';
  const pk = o.pack || {};
  const prodWanted = de && pk.format?.product && (k.products || []).some((p) => p.value === pk.format.product) ? pk.format.product : k.product;
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('DHL-Etikett für {nr}', { nr: esc(o.number) })}</h2>
    <p class="meta">${esc(o.buyer?.name || '')} · ${esc([o.buyer?.street, `${o.buyer?.zip || ''} ${o.buyer?.city || ''}`, o.buyer?.country].filter(Boolean).join(', '))}</p>
    ${k.sandbox ? `<p class="ps-low"><b aria-hidden="true">!</b><span>${t('Sandbox-Modus: Das Etikett ist nur ein Test und nicht gültig.')}</span></p>` : ''}
    <div class="two">
      <label>${t('Gewicht (g)')}<input name="weightG" type="number" min="10" max="31500" value="${pk.weightG || k.weightG || 500}"></label>
      <label>${t('Produkt')}<select name="product">${(k.products || []).filter((p) => (de ? p.value !== 'V53WPAK' : p.value === 'V53WPAK')).map((p) => `<option value="${esc(p.value)}" ${p.value === prodWanted ? 'selected' : ''}>${esc(t(p.label))}</option>`).join('')}</select></label>
    </div>
    ${pk.boxId ? `<p class="meta">${t('{b}: Ware {a} g + Karton {c} g + Polster {p} g', { b: esc(pk.boxName), a: pk.goodsG, c: pk.boxG, p: pk.padG })}${pk.format ? ` · ${t('passt als {f}', { f: esc(pk.format.name) })}` : ''}${pk.missing ? ` · <span class="warn">${t('Gewicht unvollständig – bitte prüfen')}</span>` : ''}</p>` : ''}
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Etikett erstellen')}</button></div></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button.b-go', d);
    btn.disabled = true;
    try {
      const r = await api(`sales/orders/${o.id}/label`, { method: 'POST', body: { weightG: Number(e.target.weightG.value), product: e.target.product.value } });
      toast(t('Etikett {n} erstellt', { n: r.order.label.shipmentNo }));
      if (r.warnings?.length) toast(r.warnings.join(' · '));
      window.open(`api/sales/orders/${o.id}/label`, '_blank');
      d.close();
      $$('#dialogs dialog').forEach((x) => x.close());
      reload('sales');
    } catch (err) { formError(d, err.message); btn.disabled = false; }
  });
}

function slPacklist() {
  const list = (S.slOrders || []).filter((o) => o.status === 'versandbereit');
  const w = window.open('', '_blank');
  if (!w) return toast(t('Bitte Pop-ups für PrintDock erlauben.'), true);
  const page = list.map((o) => { const b = o.buyer || {}; return `<section><h2>${esc(o.channelLabel)} ${esc(o.number)}</h2><p class="to"><b>${esc(b.name || '')}</b><br>${[b.street, b.street2, `${b.zip || ''} ${b.city || ''}`.trim(), b.country].filter(Boolean).map(esc).join('<br>')}</p>
    <table>${(o.items || []).map((it) => `<tr><td class="q">${it.qty} ×</td><td>${esc(it.title)}${it.variant ? ` (${esc(it.variant)})` : ''}${it.personalization ? `<br><i>✎ ${esc(it.personalization)}</i>` : ''}</td><td class="c">☐</td></tr>`).join('')}</table>
    <p class="m">${o.shipBy ? `${t('Versand bis {d}', { d: dfmt(o.shipBy) })} · ` : ''}${tfmt(o.createdAt)}</p>${o.note ? `<p class="m">✉ ${esc(o.note)}</p>` : ''}${o.gift ? `<p class="m">🎁 ${t('Geschenk')}${o.giftMessage ? `: ${esc(o.giftMessage)}` : ''}</p>` : ''}</section>`; }).join('');
  w.document.write(`<!doctype html><meta charset="utf-8"><title>${t('Packzettel')}</title><style>body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#111}section{border:1px solid #999;border-radius:8px;padding:14px 18px;margin:0 0 16px;break-inside:avoid}h2{margin:0 0 8px;font:700 18px ui-monospace,monospace}.to{font-size:16px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #ddd;padding:6px 4px}.q{width:3em;font-weight:700}.c{width:2em;text-align:center;font-size:18px}.m{color:#555;font-size:12px;margin:8px 0 0}</style>${page}<script>print()<\/script>`);
  w.document.close();
}

// ================================================================ Artikel-Zuordnung

function slRefOptions(cur) {
  const ps = (S.parts || []).map((p) => `<option value="p:${esc(p.id)}" ${cur === `p:${p.id}` ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const fs = (S.files || []).filter((f) => f.printable || cur === `f:${f.id}`).map((f) => `<option value="f:${esc(f.id)}" ${cur === `f:${f.id}` ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
  const ms = on('scad') ? (S.scadList?.models || []).map((m) => `<option value="s:${esc(m.id)}" ${cur === `s:${m.id}` ? 'selected' : ''}>${esc(m.name)}</option>`).join('') : '';
  return `<option value="">${t('– wählen –')}</option>${ps ? `<optgroup label="${esc(t('Teile'))}">${ps}</optgroup>` : ''}${fs ? `<optgroup label="${esc(t('Dateien'))}">${fs}</optgroup>` : ''}${ms ? `<optgroup label="${esc(t('Modelle (personalisiert)'))}">${ms}</optgroup>` : ''}`;
}

function vSalesMap() {
  const title = t('Artikel-Zuordnung');
  if (!S.slArticles) {
    api('sales/articles').then((r) => { S.slArticles = r; render(); }).catch((err) => toast(err.message, true));
    return `${slHead(title)}<div class="empty">${t('Lade …')}</div>`;
  }
  const list = S.slArticles;
  const rows = list.map((a, i) => {
    const what = a.parts.length
      ? a.parts.map((p) => `<span class="pt-cov ${p.target ? 'ok' : ''}">${p.qty > 1 ? `${p.qty} × ` : ''}${esc(p.target?.name || t('gelöscht'))}${p.perPlate > 1 ? ` <span class="meta">(${t('{n} je Platte', { n: p.perPlate })})</span>` : ''}</span>`).join(' ')
      : `<span class="pill pause">${t('nicht zugeordnet')}</span>`;
    return `<div class="row sl-arow" data-id="${esc(a.channel)}|${esc(a.key)}">
      <div class="c-main"><b>${esc(a.title)}</b>${a.variant ? `<div class="meta">${esc(a.variant)}</div>` : ''}<div class="meta">${esc(slCh(a.channel)?.label || a.channel)}${a.sku ? ` · SKU ${esc(a.sku)}` : ''}${a.orders ? ` · ${a.orders === 1 ? t('1 Bestellung') : t('{n} Bestellungen', { n: a.orders })}` : ''}${a.open ? ` · <b>${t('{n} offen', { n: a.open })}</b>` : ''}</div></div>
      <div>${what}${a.broken ? `<div class="meta warn">${t('Ein Teil gibt es nicht mehr – neu wählen.')}</div>` : ''}${a.mapped ? `<div class="meta">${t('Im Lager für {n} Stück', { n: a.available })}${a.stockMode === 'stock' ? ` · ${t('Bestand wird gemeldet')}` : a.stockMode === 'fixed' ? ` · ${t('meldet immer {n}', { n: a.fixedQty })}` : ''}${a.stockState?.error ? ` · <span class="warn">${esc(a.stockState.error)}</span>` : a.stockState ? ` · ${t('zuletzt {n} am {d}', { n: a.stockState.qty, d: tfmt(a.stockState.at) })}` : ''}</div>` : ''}${a.mapped ? `<div class="meta">${a.boxName ? `📦 ${esc(a.boxName)}` : t('kein Versandkarton')}${(a.weightG ?? a.partsG) != null ? ` · ${t('{g} g je Artikel', { g: a.weightG ?? a.partsG })}` : ''}</div>` : ''}</div>
      <div class="acts"><button class="b b-sm ${a.mapped ? '' : 'b-go'}" data-sl-map="${i}">${a.mapped ? t('Ändern') : t('Zuordnen')}</button></div>
    </div>`;
  }).join('');
  return `${slHead(title, `<button class="b b-sm" data-sl-act="reloadMap">${t('Aktualisieren')}</button>`)}
    <p class="meta" style="margin-top:0">${t('Hier verbindest du jeden Artikel aus deinem Shop einmal mit dem Teil (oder der Datei), das gedruckt wird. Bei Sets trägst du mehrere Teile mit Stückzahl ein. Danach legt PrintDock Aufträge für neue Bestellungen selbst an.')}</p>
    <div class="list">${list.length ? rows : `<div class="empty"><h3>${t('Noch keine Artikel')}</h3><p>${t('Artikel tauchen hier auf, sobald die erste Bestellung abgeholt wurde.')}</p></div>`}</div>`;
}

function slMapDialog(a) {
  const rowHtml = (p = {}) => `<div class="sl-mrow"><select class="in" name="ref">${slRefOptions(p.ref || '')}</select>
    <label class="meta">${t('Stück je Artikel')}<input class="in" name="qty" type="number" min="1" max="999" value="${p.qty || 1}"></label>
    <label class="meta">${t('Je Platte')}<input class="in" name="perPlate" type="number" min="1" max="500" value="${p.perPlate || 1}"></label>
    <button type="button" class="x del" data-sl-mdel title="${esc(t('Entfernen'))}">${ICON.trash}</button>
    <div class="sl-mscad" data-sl-mscad="${esc(JSON.stringify({ presetId: p.presetId || '', bind: p.bind || {} }))}" hidden></div></div>`;
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Artikel zuordnen')}</h2>
    <p><b>${esc(a.title)}</b>${a.variant ? `<br><span class="meta">${esc(a.variant)}</span>` : ''}${a.sku ? `<br><span class="meta">SKU ${esc(a.sku)}</span>` : ''}</p>
    <p class="meta">${t('Was wird für einen verkauften Artikel gedruckt? „Je Platte“ = so viele Stück passen in einen Druck.')}</p>
    <div class="sl-mrows">${(a.parts.length ? a.parts : [{}]).map(rowHtml).join('')}</div>
    <button type="button" class="b b-sm" data-sl-madd>${ICON.plus}${t('Weiteres Teil (Set)')}</button>
    <div class="two" style="margin-top:0.75rem">
      <label>${t('Versandkarton')}<select name="boxId"><option value="">${t('– keiner –')}</option>${(S.boxes?.boxes || []).map((b) => `<option value="${esc(b.id)}" ${a.boxId === b.id ? 'selected' : ''}>${esc(b.name)} (${b.l} × ${b.w} × ${b.h})</option>`).join('')}</select></label>
      <label>${t('Gewicht je Artikel (g)')}<input name="weightG" type="number" min="0" value="${a.weightG ?? ''}" placeholder="${a.partsG != null ? esc(t('aus der Druckdatei: {g} g', { g: a.partsG })) : esc(t('aus der Druckdatei'))}"></label>
    </div>
    ${slCh(a.channel)?.stockSync ? `<fieldset><legend>${t('Bestand an {ch} melden', { ch: esc(slCh(a.channel)?.label || a.channel) })}</legend>
      <label class="check"><input type="radio" name="stockMode" value="off" ${a.stockMode === 'off' ? 'checked' : ''}> ${t('Nicht melden (Menge bei Etsy selbst pflegen)')}</label>
      <label class="check"><input type="radio" name="stockMode" value="stock" ${a.stockMode === 'stock' ? 'checked' : ''}> ${t('Lagerbestand melden (so viele, wie fertig im Lager liegen)')}</label>
      <label class="check"><input type="radio" name="stockMode" value="fixed" ${a.stockMode === 'fixed' ? 'checked' : ''}> ${t('Auf Bestellung drucken: immer diese Menge melden')} <input class="in" name="fixedQty" type="number" min="1" max="999" value="${a.fixedQty || 10}" style="width:5rem"></label>
      <p class="meta">${t('Braucht die Etsy-Berechtigung für Angebote – bei älteren Verbindungen einmal „Neu verbinden“.')}</p></fieldset>` : ''}
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${a.parts.length ? `<button type="button" class="b b-fault" data-sl-mclear>${t('Zuordnung entfernen')}</button>` : ''}<span style="flex:1"></span><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`, { wide: true });
  if (typeof slScadRows === 'function') slScadRows(d);
  d.addEventListener('change', (e) => { if (e.target.matches('[name=ref]') && typeof slScadRows === 'function') slScadRows(d); });
  const save = async (list) => {
    const f = $('form', d);
    const r = await api('sales/articles', { method: 'PUT', body: { channel: a.channel, key: a.key, title: a.title, variant: a.variant, listingId: a.listingId, parts: list, boxId: f.boxId.value || null, weightG: f.weightG.value ? Number(f.weightG.value) : null, ...(f.stockMode ? { stockMode: f.stockMode.value, fixedQty: Number(f.fixedQty.value) } : {}) } });
    S.slArticles = r.articles;
    toast(r.created === 1 ? t('Gespeichert – Auftrag angelegt') : r.created ? t('Gespeichert – {n} Aufträge angelegt', { n: r.created }) : t('Gespeichert'));
    d.close();
    reload('sales', 'orders');
  };
  d.addEventListener('click', async (e) => {
    if (e.target.closest('[data-sl-madd]')) $('.sl-mrows', d).insertAdjacentHTML('beforeend', rowHtml());
    const del = e.target.closest('[data-sl-mdel]');
    if (del) { del.closest('.sl-mrow').remove(); if (!$('.sl-mrow', d)) $('.sl-mrows', d).insertAdjacentHTML('beforeend', rowHtml()); }
    if (e.target.closest('[data-sl-mclear]')) { try { await save([]); } catch (err) { formError(d, err.message); } }
  });
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const list = $$('.sl-mrow', d).map((r) => ({ ref: $('[name=ref]', r).value, qty: Number($('[name=qty]', r).value), perPlate: Number($('[name=perPlate]', r).value), ...(typeof slScadRead === 'function' ? slScadRead(r) : {}) })).filter((p) => p.ref);
    if (!list.length) return formError(d, t('Bitte ein Teil oder eine Datei wählen'));
    try { await save(list); } catch (err) { formError(d, err.message); }
  });
}

// ================================================================ Kanäle

function vSalesChan() {
  const title = t('Kanäle');
  if (!S.sales) return `${slHead(title)}<div class="empty">${t('Lade …')}</div>`;
  const cards = slChannels().map((c) => {
    const st = c.state || {};
    const status = c.internal
      ? (c.connected ? `<span class="pill pt-st ok">${t('Über das Druckportal')}</span>` : `<span class="pill pause">${c.id === 'shop' ? t('Braucht Druckportal 1.8 mit Shop') : t('Druckportal nicht verbunden')}</span> <a href="#remote" data-view="remote" data-anchor-to="portal">${t('Verbindung')}</a>`)
      : c.connected
      ? `<span class="pill pt-st ok">${t('Verbunden')}</span> ${c.account?.shopName ? `<b>${esc(c.account.shopName)}</b>` : ''}${c.account?.refreshUntil ? ` <span class="meta">· ${t('Anmeldung gültig bis {d} (verlängert sich bei jedem Abruf)', { d: dfmt(c.account.refreshUntil) })}</span>` : ''}`
      : `<span class="pill pause">${t('Nicht verbunden')}</span>`;
    const fields = c.fields.map((f) => {
      const val = c.config?.[f.key] ?? '';
      if (f.key === 'redirectUri') {
        const def = slRedirect(c.id);
        return `<label class="sl-wide">${esc(t(f.label))}<input name="cfg_${esc(f.key)}" value="${esc(val)}" placeholder="${esc(def)}" autocomplete="off">
          <span class="meta" style="font-weight:400">${t('Genau diese Adresse trägst du bei Etsy unter „Your Apps“ als Callback-URL ein. Leer = {u}', { u: `<code>${esc(def)}</code>` })} <button type="button" class="x" data-sl-copy="${esc(val || def)}" title="${esc(t('Kopieren'))}">⧉</button></span></label>`;
      }
      return fieldHtml(f, val);
    }).join('');
    return `<article class="card sl-chan" data-ch="${esc(c.id)}">
      <div class="bar-row" style="margin:0"><h3 style="margin:0">${esc(c.label)}</h3>
        <label class="mod ${c.enabled ? 'on' : ''}" style="margin-left:auto"><input type="checkbox" data-sl-enable="${esc(c.id)}" ${c.enabled ? 'checked' : ''}><span class="sw"></span><span class="mt"><b>${c.enabled ? t('An') : t('Aus')}</b></span></label></div>
      <p class="meta">${esc(t(c.hint))}</p>
      <p>${status}</p>
      ${st.lastError ? `<div class="ps-low"><b aria-hidden="true">!</b><span>${esc(t(st.lastError))}</span></div>` : ''}
      ${c.connected ? `<p class="meta">${t('Letzter Abruf')}: ${st.lastOk ? tfmt(st.lastOk) : '–'}</p>` : ''}
      ${c.id === 'etsy' && !c.connected ? slEtsyGuide() : ''}
      <form class="dlg sl-chform" data-ch="${esc(c.id)}">
        <div class="grid2">${fields}</div>
        ${c.id === 'portal' ? '' : `<label class="check"><input type="checkbox" name="autoOrder" ${c.options?.autoOrder ? 'checked' : ''}> ${c.id === 'shop' ? t('Was nicht im Lager liegt, automatisch als Auftrag anlegen') : t('Für neue Bestellungen automatisch einen Auftrag anlegen (wenn alle Artikel verknüpft sind)')}</label>`}
        <label class="check"><input type="checkbox" name="autoPlan" ${c.options?.autoPlan ? 'checked' : ''}> ${t('… und gleich in die Warteschlange einplanen')}</label>
        <label style="max-width:16rem">${t('Abruf alle … Minuten')}<input name="pollMin" type="number" min="5" max="240" value="${c.options?.pollMin || 10}"></label>
        <p class="form-error" hidden></p>
        <div class="dlg-actions" style="justify-content:flex-start;flex-wrap:wrap">
          <button class="b">${t('Speichern')}</button>
          ${c.oauth ? `<button type="button" class="b ${c.connected ? '' : 'b-go'}" data-sl-connect="${esc(c.id)}">${c.connected ? t('Neu verbinden') : t('Mit {ch} verbinden', { ch: esc(c.label) })}</button>` : ''}
          ${c.oauth ? `<button type="button" class="b" data-sl-paste="${esc(c.id)}">${t('Adresse einfügen …')}</button>` : ''}
          ${c.connected ? `<button type="button" class="b" data-sl-chsync="${esc(c.id)}">${t('Jetzt abrufen')}</button><button type="button" class="b" data-sl-test="${esc(c.id)}">${t('Testen')}</button>${c.internal ? '' : `<button type="button" class="b b-fault" data-sl-disc="${esc(c.id)}">${t('Trennen')}</button>`}` : ''}
        </div>
      </form>
    </article>`;
  }).join('');
  return `${slHead(title)}<p class="meta" style="margin-top:0">${t('Alle Bestellungen laufen durch denselben Ablauf: Auftrag oder Lager, Versand, Rechnung, Kundenkarte. Jeder Kanal lässt sich einzeln an- und ausschalten. Weitere Kanäle (eBay, Shopify, WooCommerce) folgen.')}</p>${cards}`;
}

function slEtsyGuide() {
  return `<details class="sl-guide" open><summary><b>${t('So verbindest du Etsy (einmalig, ca. 5 Minuten)')}</b></summary><ol>
    <li>${t('Auf etsy.com/developers mit deinem Shop-Konto anmelden → „Create a New App“. Name z. B. „PrintDock“, als Zweck „nur für meinen eigenen Shop“.')}</li>
    <li>${t('In der App unter „Your Apps“ den Keystring und das Shared Secret kopieren und unten eintragen.')}</li>
    <li>${t('Die Rücksprung-Adresse von unten bei Etsy als Callback-URL hinterlegen – Zeichen für Zeichen gleich.')}</li>
    <li>${t('Speichern, dann „Mit Etsy verbinden“ und bei Etsy „Allow Access“ klicken.')}</li>
  </ol><p class="meta">${t('Kommt der Browser nach der Freigabe nicht zu PrintDock zurück (z. B. weil Etsy die Adresse nicht erreicht), kopiere die komplette Adresse aus der Adresszeile und nutze „Adresse einfügen …“.')}</p></details>`;
}

function slPasteDialog(id) {
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Adresse nach der Freigabe einfügen')}</h2>
    <p class="meta">${t('Nach „Allow Access“ landet der Browser auf der Rücksprung-Adresse – auch wenn die Seite nicht lädt, steht in der Adresszeile ein langer Link mit „code=“. Den komplett hier einfügen.')}</p>
    <label>${t('Adresse')}<input name="url" autocomplete="off" required placeholder="https://…?code=…&state=…"></label>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Verbinden')}</button></div></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const ch = await api(`sales/channels/${id}/finish`, { method: 'POST', body: { url: e.target.url.value.trim() } });
      toast(t('{ch} verbunden', { ch: ch.label }));
      d.close();
      reload('sales');
    } catch (err) { formError(d, err.message); }
  });
}

async function slSaveForm(form) {
  const id = form.dataset.ch;
  const body = {
    config: readFields(form),
    options: { autoOrder: form.autoOrder ? form.autoOrder.checked : undefined, autoPlan: form.autoPlan.checked, pollMin: Number(form.pollMin.value) },
  };
  await api(`sales/channels/${id}`, { method: 'PUT', body });
}

// ================================================================ Ereignisse

VIEW_FN.sales = vSales;
// früher „Artikel-Zuordnung“ – jetzt Geschäft → Artikel (alte Adresse leitet weiter)
VIEW_FN.salesmap = () => { setTimeout(() => setView('articles')); return ''; };
VIEW_FN.saleschan = vSalesChan;

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-sl-filter],[data-sl-act],[data-sl-open],[data-sl-prod],[data-sl-ship],[data-sl-stock],[data-sl-unlink],[data-sl-del],[data-sl-map],[data-sl-connect],[data-sl-paste],[data-sl-chsync],[data-sl-test],[data-sl-disc],[data-sl-copy],[data-sl-hold],[data-sl-inv],[data-sl-label],[data-sl-labeldel]');
  if (!el) return;
  const ds = el.dataset;
  // Klick auf Knopf in der Zeile öffnet nicht den Dialog
  if (ds.slOpen !== undefined && e.target.closest('button,a,select,input') && e.target.closest('button,a,select,input') !== el) return;
  const find = (id) => (S.slOrders || []).find((o) => o.id === id);
  if (ds.slFilter) { S.slFilter = ds.slFilter; return render(); }
  if (ds.slAct === 'sync') {
    S.slBusy = true; render();
    const r = await run(() => api('sales/sync', { method: 'POST' }));
    S.slBusy = false;
    if (r) {
      const errs = Object.entries(r).filter(([, v]) => v?.error);
      if (errs.length) toast(errs.map(([k, v]) => `${slCh(k)?.label || k}: ${v.error}`).join(' · '), true);
      else { const n = Object.values(r).reduce((a, v) => a + (v?.added || 0), 0); toast(n === 1 ? t('1 neue Bestellung') : n ? t('{n} neue Bestellungen', { n }) : t('Nichts Neues')); }
    }
    return reload('sales', 'orders');
  }
  if (ds.slAct === 'seenAll') { await run(() => api('sales/seen', { method: 'POST' })); return reload('sales'); }
  if (ds.slAct === 'packlist') return slPacklist();
  if (ds.slAct === 'reloadMap') { S.slArticles = await run(() => api('sales/articles')) || S.slArticles; return render(); }
  if (ds.slOpen) { const o = find(ds.slOpen); if (o) slOrderDialog(o); return; }
  if (ds.slProd) {
    const r = await run(() => api(`sales/orders/${ds.slProd}/production`, { method: 'POST', body: { plan: false } }));
    if (r) { toast(r.message); $$('#dialogs dialog').forEach((x) => x.close()); reload('sales', 'orders', 'queue'); }
    return;
  }
  if (ds.slShip) { const o = find(ds.slShip); if (o) slShipDialog(o); return; }
  if (ds.slStock) {
    const [id, v] = ds.slStock.split(':');
    const r = await run(() => api(`sales/orders/${id}/stock`, { method: 'POST', body: { on: v === '1' } }), v === '1' ? t('Wird aus dem Lager versendet') : t('Gespeichert'));
    if (r) { $$('#dialogs dialog').forEach((x) => x.close()); reload('sales'); }
    return;
  }
  if (ds.slUnlink) { if (await run(() => api(`sales/orders/${ds.slUnlink}/unlink`, { method: 'POST' }), t('Gelöst'))) { $$('#dialogs dialog').forEach((x) => x.close()); reload('sales'); } return; }
  if (ds.slDel) {
    if (!(await confirmBox(t('Bestellung entfernen?'), t('Sie verschwindet nur aus PrintDock – beim Kanal bleibt alles, wie es ist.'), t('Entfernen'), 'b-fault'))) return;
    if (await run(() => api(`sales/orders/${ds.slDel}`, { method: 'DELETE' }), t('Entfernt'))) { $$('#dialogs dialog').forEach((x) => x.close()); reload('sales'); }
    return;
  }
  if (ds.slMap) { const a = S.slArticles?.[Number(ds.slMap)]; if (a) slMapDialog(a); return; }
  if (ds.slCopy) {
    try { await navigator.clipboard.writeText(ds.slCopy); toast(t('Kopiert')); } catch { toast(ds.slCopy); }
    return;
  }
  if (ds.slConnect) {
    const form = $(`form.sl-chform[data-ch="${ds.slConnect}"]`);
    // Neues Fenster sofort öffnen (sonst blockt der Browser das Pop-up), Adresse danach setzen
    const w = window.open('about:blank', '_blank');
    try {
      if (form) await slSaveForm(form);
      const r = await api(`sales/channels/${ds.slConnect}/connect`, { method: 'POST', body: { redirectUri: slRedirect(ds.slConnect) } });
      if (w) w.location = r.url; else location.href = r.url;
    } catch (err) {
      w?.close();
      toast(err.message, true);
    }
    return;
  }
  if (ds.slPaste) return slPasteDialog(ds.slPaste);
  if (ds.slHold) {
    const [id, v] = ds.slHold.split(':');
    if (await run(() => api(`sales/orders/${id}/hold`, { method: 'POST', body: { on: v === '1' } }), v === '1' ? t('Angehalten') : t('Geht weiter'))) { $$('#dialogs dialog').forEach((x) => x.close()); reload('sales', 'orders'); }
    return;
  }
  if (ds.slInv) {
    const dr = await run(() => api(`sales/orders/${ds.slInv}/invoice`, { method: 'POST' }));
    if (dr) { $$('#dialogs dialog').forEach((x) => x.close()); reload('sales'); if (typeof invDraftDialog === 'function') invDraftDialog(dr.id); }
    return;
  }
  if (ds.slLabel) { const o = find(ds.slLabel); if (o) slLabelDialog(o); return; }
  if (ds.slLabeldel) {
    if (!(await confirmBox(t('Etikett stornieren?'), t('Das Etikett wird bei DHL storniert und ist danach ungültig.'), t('Stornieren'), 'b-fault'))) return;
    if (await run(() => api(`sales/orders/${ds.slLabeldel}/label`, { method: 'DELETE' }), t('Etikett storniert'))) { $$('#dialogs dialog').forEach((x) => x.close()); reload('sales'); }
    return;
  }
  if (ds.slChsync) {
    const r = await run(() => api(`sales/channels/${ds.slChsync}/sync`, { method: 'POST' }));
    if (r) toast(r.added === 1 ? t('1 neue Bestellung') : r.added ? t('{n} neue Bestellungen', { n: r.added }) : t('Nichts Neues'));
    return reload('sales', 'orders');
  }
  if (ds.slTest) { await run(() => api(`sales/channels/${ds.slTest}/test`, { method: 'POST' }), t('Verbindung klappt')); return reload('sales'); }
  if (ds.slDisc) {
    if (!(await confirmBox(t('Verbindung trennen?'), t('PrintDock holt dann keine Bestellungen mehr ab. Bisherige Bestellungen bleiben erhalten.'), t('Trennen'), 'b-fault'))) return;
    await run(() => api(`sales/channels/${ds.slDisc}/disconnect`, { method: 'POST' }), t('Getrennt'));
    return reload('sales');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const row = e.target.closest?.('[data-sl-open]');
  if (row && e.target === row) row.click();
});

document.addEventListener('change', async (e) => {
  const en = e.target.closest('[data-sl-enable]');
  if (!en) return;
  const id = en.dataset.slEnable;
  const form = $(`form.sl-chform[data-ch="${id}"]`);
  try {
    if (form && en.checked) await slSaveForm(form);
    await api(`sales/channels/${id}`, { method: 'PUT', body: { enabled: en.checked } });
    toast(en.checked ? t('Kanal eingeschaltet') : t('Kanal ausgeschaltet'));
  } catch (err) {
    en.checked = !en.checked;
    toast(err.message, true);
  }
  reload('sales');
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form.sl-chform');
  if (!form) return;
  e.preventDefault();
  try {
    await slSaveForm(form);
    toast(t('Gespeichert'));
    reload('sales');
  } catch (err) { formError(form, err.message); }
});

// Nach dem Rücksprung von der Anmeldung: Kanäle neu laden
window.addEventListener('focus', () => { if (S.view === 'saleschan' && on('sales')) reload('sales'); });

/* PrintDock – Verkauf: Rechnungen (GoBD), Kunden, Lager, Regeln, Firma & Belege (inkl. DATEV und DHL).
   Ergänzt sales-ui.js. */

Object.assign(S, { invList: null, invSet: null, invQ: '', invFilter: '', custList: null, custQ: '', stockData: null, slVerify: null });

loaders.salesDocs = async () => {
  if (!on('sales') || S.app?.me?.role === 'operator') return;
  const jobs = [api('sales/invoices/settings').then((r) => { S.invSet = r; })];
  if (S.invList || S.view === 'salesinv') jobs.push(api('sales/invoices').then((r) => { S.invList = r; }));
  if (S.custList || S.view === 'salescust') jobs.push(api('sales/customers').then((r) => { S.custList = r; }));
  if (S.stockData || S.view === 'salesstock') jobs.push(api('sales/stock').then((r) => { S.stockData = r; }));
  await Promise.all(jobs);
};
{
  const base = loaders.sales;
  loaders.sales = async () => { await base(); if (S.stockData) S.stockData = await api('sales/stock').catch(() => S.stockData); };
}

const lazy = (key, path, title) => {
  if (S[key]) return null;
  api(path).then((r) => { S[key] = r; render(); }).catch((err) => toast(err.message, true));
  return `${slHead(title)}<div class="empty">${t('Lade …')}</div>`;
};
const INV_STATUS = { entwurf: ['Entwurf', 'pause'], offen: ['Offen', 'neu'], bezahlt: ['Bezahlt', 'ok'], storniert: ['Storniert', 'storno'], storno: ['Storno', 'angebot'] };
const invPill = (r) => { const [l, c] = INV_STATUS[r.status] || [r.status, '']; return `<span class="pill pt-st ${c}">${esc(t(l))}</span>`; };
const closeAll = () => $$('#dialogs dialog').forEach((x) => x.close());
const numIn = (v) => Number(String(v ?? '').replace(/\s|€/g, '').replace(',', '.')) || 0;

// ================================================================ Rechnungen

function vSalesInv() {
  const title = t('Rechnungen');
  const w = lazy('invList', 'sales/invoices', title);
  if (w) return w;
  const set = S.invSet;
  const q = S.invQ.toLowerCase();
  const f = S.invFilter;
  const recs = S.invList.records.filter((r) => (!f || r.status === f) && (!q || [r.number, r.buyer?.name, r.buyer?.company, r.source?.extNumber].some((v) => String(v || '').toLowerCase().includes(q))));
  const drafts = S.invList.drafts;
  const sum = (list) => list.reduce((a, r) => a + (r.type === 'storno' ? -1 : 1) * r.totals.gross, 0);
  const chips = [['', 'Alle'], ['offen', 'Offen'], ['bezahlt', 'Bezahlt'], ['storniert', 'Storniert'], ['storno', 'Storno']]
    .map(([k, l]) => `<button class="chip" data-inv-filter="${k}" aria-pressed="${S.invFilter === k}">${esc(t(l))}</button>`).join('');
  const row = (r, draft = false) => `<div class="row sl-irow ${r.status === 'storniert' ? 'dim' : ''}" data-inv-open="${r.id}" data-draft="${draft ? 1 : 0}" tabindex="0" role="button">
      <div><span class="lbl">${t('Nr')}</span><b class="vl ps-nr">${esc(draft ? t('Entwurf') : r.number)}</b><div class="meta">${dfmt(r.date)}</div></div>
      <div class="c-main"><b>${esc(r.buyer?.company || r.buyer?.name || '–')}</b><div class="meta">${esc(r.source ? `${r.source.channelLabel || ''} ${r.source.extNumber || ''}` : t('Manuell'))}${r.refNumber ? ` · ${t('zu {nr}', { nr: esc(r.refNumber) })}` : ''}${r.cancelledNumber ? ` · ${t('storniert durch {nr}', { nr: esc(r.cancelledNumber) })}` : ''}</div>${r.warnings?.length ? `<div class="meta warn">⚠ ${esc(r.warnings[0])}</div>` : ''}</div>
      <div><span class="lbl">${t('Betrag')}</span><b>${r.type === 'storno' ? '−' : ''}${slMoney(r.totals.gross, r.currency)}</b></div>
      <div><span class="lbl">${t('Status')}</span>${invPill(r)}</div>
      <div class="acts">${draft ? `<button class="b b-sm b-go" data-inv-final="${r.id}">${t('Festschreiben')}</button>` : `<a class="b b-sm" href="api/sales/invoices/${esc(r.id)}/pdf" target="_blank" rel="noopener">PDF</a>`}</div>
    </div>`;
  const miss = set?.missing || [];
  const v = S.slVerify;
  return `${slHead(title, `<button class="b b-sm" data-inv-act="verify">${t('Prüfen')}</button><button class="b b-sm" data-inv-act="export">${t('Export …')}</button><button class="b b-sm b-go" data-inv-act="new">${ICON.plus}${t('Neue Rechnung')}</button>`)}
    ${miss.length ? `<div class="ps-low"><b aria-hidden="true">!</b><span>${t('Vor der ersten Rechnung fehlen noch Firmendaten: {m}.', { m: esc(miss.map((x) => t(x)).join(', ')) })} <a href="#salesset" data-view="salesset">${t('Firma & Belege …')}</a></span></div>` : ''}
    ${v ? `<div class="${v.ok ? 'sl-okbox' : 'ps-low'}"><b aria-hidden="true">${v.ok ? '✓' : '!'}</b><span>${v.ok ? t('Belegjournal geprüft: {n} Belege, Hash-Kette vollständig, keine Datei verändert, keine Nummernlücke.', { n: v.count }) : `<b>${t('Probleme im Belegjournal:')}</b> ${v.problems.map(esc).join(' · ')}`}</span></div>` : ''}
    ${drafts.length ? `<h3 class="sl-h3">${t('Entwürfe')}</h3><div class="list">${drafts.map((x) => row(x, true)).join('')}</div>` : ''}
    <div class="bar-row" style="margin-top:1rem"><div class="chips">${chips}</div><input class="in" type="search" data-inv-search value="${esc(S.invQ)}" placeholder="${esc(t('Suchen …'))}" style="max-width:14rem"><span style="flex:1"></span><span class="meta">${t('{n} Belege · Summe {s}', { n: recs.length, s: slMoney(sum(recs)) })}</span></div>
    <div class="list">${recs.length ? `<div class="row sl-irow head"><div>${t('Nr')}</div><div>${t('Kunde')}</div><div>${t('Betrag')}</div><div>${t('Status')}</div><div></div></div>${recs.map((r) => row(r)).join('')}`
      : `<div class="empty"><h3>${t('Noch keine Rechnungen')}</h3><p>${t('Rechnungen entstehen aus Bestellungen (Bestellung öffnen → „Rechnung erstellen“), automatisch beim Versand (Firma & Belege) oder von Hand.')}</p></div>`}</div>`;
}

/** Entwurf bearbeiten */
async function invDraftDialog(id) {
  let x;
  try { x = await api(`sales/invoices/${id}`); } catch (err) { return toast(err.message, true); }
  const small = S.invSet?.company?.smallBusiness;
  const b = x.buyer || {};
  const lineRow = (l = {}) => `<div class="sl-lrow">
      <input class="in" name="title" value="${esc(l.title || '')}" placeholder="${esc(t('Bezeichnung'))}">
      <input class="in" name="qty" value="${esc(String(l.qty ?? 1).replace('.', ','))}" inputmode="decimal" title="${esc(t('Menge'))}">
      <input class="in" name="unitPrice" value="${esc(String(l.unitPrice ?? l.unitGross ?? '').replace('.', ','))}" inputmode="decimal" title="${esc(t('Einzelpreis'))}">
      ${small ? '' : `<select class="in" name="taxRate">${[19, 7, 0].map((r) => `<option value="${r}" ${Number(l.taxRate ?? S.invSet?.settings?.taxRate ?? 19) === r ? 'selected' : ''}>${r} %</option>`).join('')}</select>`}
      <button type="button" class="x del" data-inv-ldel title="${esc(t('Entfernen'))}">${ICON.trash}</button>
      <input class="in sl-ldetail" name="detail" value="${esc(l.detail || '')}" placeholder="${esc(t('Zusatz (optional), z. B. Variante'))}">
    </div>`;
  const d = openDialog(`<form class="dlg sl-invdlg" method="dialog">
    <h2>${t('Rechnungsentwurf')}${x.source ? ` <small class="meta">${esc(x.source.channelLabel || '')} ${esc(x.source.extNumber || '')}</small>` : ''}</h2>
    ${(x.warnings || []).map((w) => `<div class="ps-low"><b aria-hidden="true">!</b><span>${esc(w)}</span></div>`).join('')}
    <fieldset><legend>${t('Kunde')}</legend>
      <div class="two"><label>${t('Name')}<input name="b_name" value="${esc(b.name || '')}"></label><label>${t('Firma (optional)')}<input name="b_company" value="${esc(b.company || '')}"></label></div>
      <div class="two"><label>${t('Straße und Nr.')}<input name="b_street" value="${esc(b.street || '')}"></label><label>${t('Adresszusatz')}<input name="b_street2" value="${esc(b.street2 || '')}"></label></div>
      <div class="three"><label>${t('PLZ')}<input name="b_zip" value="${esc(b.zip || '')}"></label><label>${t('Ort')}<input name="b_city" value="${esc(b.city || '')}"></label><label>${t('Land')}<input name="b_country" value="${esc(b.country || 'DE')}" maxlength="2"></label></div>
      <div class="two"><label>${t('E-Mail')}<input name="b_email" value="${esc(b.email || '')}"></label><label>${t('USt-IdNr. (Firmenkunden)')}<input name="b_vatId" value="${esc(b.vatId || '')}"></label></div>
    </fieldset>
    <div class="three">
      <label>${t('Rechnungsdatum')}<input type="date" name="date" value="${esc(x.date || todayISO())}"></label>
      <label>${t('Leistungsdatum')}<input type="date" name="serviceDate" value="${esc(x.serviceDate || x.date || todayISO())}"></label>
      <label>${t('Preise')}<select name="priceMode"><option value="gross" ${x.priceMode !== 'net' ? 'selected' : ''}>${t('Brutto (inkl. USt.)')}</option><option value="net" ${x.priceMode === 'net' ? 'selected' : ''}>${t('Netto (zzgl. USt.)')}</option></select></label>
    </div>
    <fieldset><legend>${t('Positionen')}</legend>
      <div class="sl-lrow head"><span>${t('Bezeichnung')}</span><span>${t('Menge')}</span><span>${t('Einzelpreis')}</span>${small ? '' : `<span>${t('USt.')}</span>`}<span></span></div>
      <div class="sl-lines">${(x.lines.length ? x.lines : [{}]).map((l, i) => lineRow({ ...l, unitPrice: x.lines[i] ? (x.priceMode === 'net' ? l.unitNet : l.unitGross) : '' })).join('')}</div>
      <button type="button" class="b b-sm" data-inv-ladd>${ICON.plus}${t('Position')}</button>
      <p class="meta sl-total"></p>
    </fieldset>
    <label class="check"><input type="checkbox" name="paid" ${x.paid ? 'checked' : ''}> ${t('Bereits bezahlt')}</label>
    <label>${t('Zahlungshinweis')}<input name="paymentInfo" value="${esc(x.paymentInfo || '')}" placeholder="${esc(t('leer = automatisch (Zahlungsziel bzw. bezahlt)'))}"></label>
    <label>${t('Bemerkung auf der Rechnung')}<textarea name="note" rows="2">${esc(x.note || '')}</textarea></label>
    <p class="meta">${t('Ein Entwurf hat noch keine Nummer und lässt sich frei ändern. Festschreiben vergibt die nächste Rechnungsnummer ({n}) – danach ist die Rechnung unveränderbar, Korrekturen gehen nur per Storno.', { n: esc(S.invSet?.next || '') })}</p>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button type="button" class="b b-fault" data-inv-ddel>${t('Entwurf löschen')}</button><span style="flex:1"></span><button type="button" class="b" data-inv-preview>${t('Vorschau')}</button><button class="b" value="save">${t('Speichern')}</button><button type="button" class="b b-go" data-inv-dfinal>${t('Festschreiben')}</button></div>
  </form>`, { wide: true });
  const form = $('form', d);
  const collect = () => ({
    buyer: Object.fromEntries(['name', 'company', 'street', 'street2', 'zip', 'city', 'country', 'email', 'vatId'].map((k) => [k, form[`b_${k}`].value])),
    date: form.date.value, serviceDate: form.serviceDate.value, priceMode: form.priceMode.value, paid: form.paid.checked,
    paymentInfo: form.paymentInfo.value, note: form.note.value,
    lines: $$('.sl-lrow:not(.head)', d).map((r) => ({ title: $('[name=title]', r).value, detail: $('[name=detail]', r).value, qty: numIn($('[name=qty]', r).value), unitPrice: numIn($('[name=unitPrice]', r).value), ...($('[name=taxRate]', r) ? { taxRate: Number($('[name=taxRate]', r).value) } : {}) })).filter((l) => l.title || l.unitPrice),
  });
  const total = () => {
    const ls = collect().lines;
    const g = ls.reduce((a, l) => a + l.qty * l.unitPrice * (form.priceMode.value === 'net' && !small ? 1 + (l.taxRate ?? 19) / 100 : 1), 0);
    $('.sl-total', d).textContent = t('Summe ca. {s}', { s: slMoney(g) });
  };
  total();
  d.addEventListener('input', total);
  const save = async () => { await api(`sales/invoices/drafts/${id}`, { method: 'PUT', body: collect() }); };
  d.addEventListener('click', async (e) => {
    if (e.target.closest('[data-inv-ladd]')) { $('.sl-lines', d).insertAdjacentHTML('beforeend', lineRow({})); return; }
    const del = e.target.closest('[data-inv-ldel]');
    if (del) { del.closest('.sl-lrow').remove(); total(); return; }
    if (e.target.closest('[data-inv-preview]')) {
      const w = window.open('about:blank', '_blank');
      try { await save(); if (w) w.location = `api/sales/invoices/drafts/${id}/preview`; } catch (err) { w?.close(); formError(d, err.message); }
      return;
    }
    if (e.target.closest('[data-inv-ddel]')) {
      if (!(await confirmBox(t('Entwurf löschen?'), t('Der Entwurf hat noch keine Nummer und wird einfach verworfen.'), t('Löschen'), 'b-fault'))) return;
      try { await api(`sales/invoices/drafts/${id}`, { method: 'DELETE' }); d.close(); invReload(); } catch (err) { formError(d, err.message); }
      return;
    }
    if (e.target.closest('[data-inv-dfinal]')) {
      try {
        await save();
        if (!(await confirmBox(t('Rechnung festschreiben?'), t('Die Rechnung bekommt die Nummer {n} und lässt sich danach nicht mehr ändern oder löschen – nur noch stornieren.', { n: S.invSet?.next || '' }), t('Festschreiben'), 'b-go'))) return;
        const r = await api(`sales/invoices/drafts/${id}/finalize`, { method: 'POST' });
        toast(t('Rechnung {n} festgeschrieben', { n: r.number }));
        d.close();
        window.open(`api/sales/invoices/${r.id}/pdf`, '_blank');
        invReload();
      } catch (err) { formError(d, err.message); }
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await save(); toast(t('Gespeichert')); d.close(); invReload(); } catch (err) { formError(d, err.message); }
  });
}

function invRecordDialog(r) {
  const lines = r.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${fnum(l.qty, l.qty % 1 ? 2 : 0)} ${esc(l.unit || '')}</td><td>${esc(l.title)}${l.detail ? `<div class="meta">${esc(l.detail)}</div>` : ''}</td><td class="num">${slMoney(r.priceMode === 'net' ? l.net : l.gross, r.currency)}</td></tr>`).join('');
  const b = r.buyer || {};
  const btns = [];
  if (r.type === 'rechnung' && r.status !== 'storniert') {
    btns.push(r.status === 'bezahlt' ? `<button type="button" class="b" data-inv-paid="${r.id}:0">${t('Als offen markieren')}</button>` : `<button type="button" class="b" data-inv-paid="${r.id}:1">${t('Als bezahlt markieren')}</button>`);
    btns.push(`<button type="button" class="b b-fault" data-inv-cancel="${r.id}">${t('Stornieren …')}</button>`);
  }
  openDialog(`<div class="dlg ps-odlg">
    <h2>${esc(r.type === 'storno' ? t('Storno') : t('Rechnung'))} ${esc(r.number)} ${invPill(r)}</h2>
    <div class="two">
      <div><b>${esc(b.company || b.name || '')}</b>${b.company && b.name ? `<br>${esc(b.name)}` : ''}<br>${esc(b.street || '')}<br>${esc(`${b.zip || ''} ${b.city || ''}`)}${b.vatId ? `<br><span class="meta">USt-IdNr.</span> ${esc(b.vatId)}` : ''}</div>
      <div><span class="meta">${t('Rechnungsdatum')}</span> ${dfmt(r.date)}<br><span class="meta">${t('Leistungsdatum')}</span> ${dfmt(r.serviceDate)}${r.refNumber ? `<br><span class="meta">${t('Bezug')}</span> ${esc(r.refNumber)}` : ''}${r.cancelledNumber ? `<br><span class="meta">${t('Storniert durch')}</span> ${esc(r.cancelledNumber)}` : ''}${r.paidAt ? `<br><span class="meta">${t('Bezahlt')}</span> ${tfmt(r.paidAt)} ${esc(r.paidHow || '')}` : ''}<br><span class="meta">${t('Prüfsumme')}</span> <code>${esc(r.hashShort)}</code></div>
    </div>
    <table class="ps-items">${lines}${r.totals.byRate.filter((x) => x.tax).map((x) => `<tr><td></td><td></td><td>${t('USt. {r} %', { r: x.rate })}</td><td class="num">${slMoney(x.tax, r.currency)}</td></tr>`).join('')}<tr class="sum"><td></td><td></td><td>${t('Gesamt')}</td><td class="num">${r.type === 'storno' ? '−' : ''}${slMoney(r.totals.gross, r.currency)}</td></tr></table>
    <div class="dlg-actions"><a class="b" href="api/sales/invoices/${esc(r.id)}/pdf" target="_blank" rel="noopener">PDF</a><a class="b" href="api/sales/invoices/${esc(r.id)}/pdf?dl=1">${t('Herunterladen')}</a>${r.files?.xml ? `<a class="b" href="api/sales/invoices/${esc(r.id)}/xml">XRechnung</a>` : ''}<span style="flex:1"></span>${btns.join('')}<button class="b" type="button" data-close>${t('Schließen')}</button></div></div>`, { wide: true });
}

function invExportDialog() {
  const y = new Date().getFullYear();
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Export für Steuerberater')}</h2>
    <div class="two"><label>${t('Von')}<input type="date" name="from" value="${y}-01-01"></label><label>${t('Bis')}<input type="date" name="to" value="${todayISO()}"></label></div>
    <div class="sl-docs" style="flex-direction:column;align-items:stretch">
      <button type="button" class="b" data-exp="zip">${t('Belegpaket (ZIP): alle PDFs, XRechnung, Rechnungsausgangsbuch, Journal, Prüfprotokoll, DATEV')}</button>
      <button type="button" class="b" data-exp="datev">${t('DATEV-Buchungsstapel (CSV)')}</button>
      <button type="button" class="b" data-exp="ledger">${t('Rechnungsausgangsbuch (CSV für Excel)')}</button>
      <a class="b" href="api/sales/invoices/procedure">${t('Verfahrensdokumentation (Vorlage)')}</a>
    </div>
    <p class="meta">${t('Kontenrahmen und Konten für DATEV stellst du unter Firma & Belege ein.')}</p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Schließen')}</button></div></form>`);
  d.addEventListener('click', (e) => {
    const b = e.target.closest('[data-exp]');
    if (!b) return;
    const f = $('form', d);
    location.href = `api/sales/invoices/export/${b.dataset.exp}?from=${encodeURIComponent(f.from.value)}&to=${encodeURIComponent(f.to.value)}`;
  });
}

function invReload() {
  S.invList = null;
  reload('salesDocs', 'sales');
}

// ================================================================ Kunden

function vSalesCust() {
  const title = t('Kunden');
  const w = lazy('custList', 'sales/customers', title);
  if (w) return w;
  const q = S.custQ.toLowerCase();
  const list = S.custList.filter((c) => !q || [c.nr, c.name, c.company, c.email, c.city].some((v) => String(v || '').toLowerCase().includes(q)));
  const rows = list.map((c) => `<div class="row sl-crow" data-cust-open="${c.id}" tabindex="0" role="button">
      <div><b class="vl ps-nr">${esc(c.nr)}</b></div>
      <div class="c-main"><b>${esc(c.company || c.name || '–')}</b>${c.company && c.name ? ` <span class="meta">${esc(c.name)}</span>` : ''}<div class="meta">${esc([c.zip, c.city, c.country && c.country !== 'DE' ? c.country : ''].filter(Boolean).join(' '))}${c.email ? ` · ${esc(c.email)}` : ''}</div></div>
      <div><span class="lbl">${t('Bestellungen')}</span><b>${c.orders}</b></div>
      <div><span class="lbl">${t('Umsatz')}</span><b>${slMoney(c.revenue)}</b></div>
      <div><span class="lbl">${t('Zuletzt')}</span>${c.lastAt ? dfmt(c.lastAt) : '–'}</div>
    </div>`).join('');
  return `${slHead(title, `<input class="in" type="search" data-cust-search value="${esc(S.custQ)}" placeholder="${esc(t('Suchen …'))}" style="max-width:14rem"><button class="b b-sm b-go" data-cust-new>${ICON.plus}${t('Neuer Kunde')}</button>`)}
    <p class="meta" style="margin-top:0">${t('Kunden entstehen automatisch aus Bestellungen (gleiche E-Mail oder gleicher Name + PLZ). Firma und USt-IdNr. ergänzen – das landet dann auf der Rechnung.')}</p>
    <div class="list">${list.length ? `<div class="row sl-crow head"><div>${t('Nr')}</div><div>${t('Kunde')}</div><div>${t('Bestellungen')}</div><div>${t('Umsatz')}</div><div>${t('Zuletzt')}</div></div>${rows}` : `<div class="empty"><h3>${t('Noch keine Kunden')}</h3></div>`}</div>`;
}

async function custDialog(id) {
  let c = { country: 'DE', orderList: [], invoices: [] };
  if (id) { try { c = await api(`sales/customers/${id}`); } catch (err) { return toast(err.message, true); } }
  const f = (k, l, extra = '') => `<label>${t(l)}<input name="${k}" value="${esc(c[k] || '')}" ${extra}></label>`;
  const orders = [
    ...(c.orderList || []).map((o) => ({ at: o.createdAt, html: `<li><a href="#" data-cust-order="${o.id}">${esc(o.channelLabel)} ${esc(o.number)}</a> · ${dfmt(o.createdAt)} · ${slMoney(o.total, o.currency)} · ${slPill(o)}</li>` })),
    // aus dem Druckportal und dem Portal-Shop (gemeinsamer Kundenstamm)
    ...(c.external || []).map((e) => ({ at: e.at, html: `<li><a href="#" data-eg-open="${esc(e.key)}" data-close>${esc(t(e.srcLabel))} ${esc(e.number)}</a> · ${dfmt(e.at)}${e.total != null ? ` · ${slMoney(e.total, 'EUR')}` : ''} · ${typeof egPill === 'function' ? egPill(e.status) : esc(e.status)}</li>` })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at))).map((x) => x.html).join('');
  const nOrders = (c.orderList || []).length + (c.external || []).length;
  const invs = (c.invoices || []).map((r) => `<li><a href="api/sales/invoices/${esc(r.id)}/pdf" target="_blank" rel="noopener">${esc(r.number)}</a> · ${dfmt(r.date)} · ${r.type === 'storno' ? '−' : ''}${slMoney(r.totals.gross, r.currency)} · ${invPill(r)}</li>`).join('');
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${id ? `${esc(c.nr)} ${esc(c.company || c.name || '')}` : t('Neuer Kunde')}</h2>
    <div class="two">${f('name', 'Name')}${f('company', 'Firma (optional)')}</div>
    <div class="two">${f('street', 'Straße und Nr.')}${f('street2', 'Adresszusatz')}</div>
    <div class="three">${f('zip', 'PLZ')}${f('city', 'Ort')}${f('country', 'Land', 'maxlength="2"')}</div>
    <div class="three">${f('email', 'E-Mail')}${f('phone', 'Telefon')}${f('vatId', 'USt-IdNr.')}</div>
    <label>${t('Notiz')}<textarea name="note" rows="2">${esc(c.note || '')}</textarea></label>
    ${orders ? `<details open><summary>${t('Bestellungen ({n})', { n: nOrders })}</summary><ul class="ps-log">${orders}</ul></details>` : ''}
    ${invs ? `<details><summary>${t('Rechnungen ({n})', { n: c.invoices.length })}</summary><ul class="ps-log">${invs}</ul></details>` : ''}
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${id ? `<button type="button" class="b b-fault" data-cust-del>${t('Löschen')}</button>` : ''}<span style="flex:1"></span><button type="button" class="b" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`, { wide: true });
  const form = $('form', d);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(['name', 'company', 'street', 'street2', 'zip', 'city', 'country', 'email', 'phone', 'vatId', 'note'].map((k) => [k, form[k].value]));
    try { await api(id ? `sales/customers/${id}` : 'sales/customers', { method: id ? 'PUT' : 'POST', body }); toast(t('Gespeichert')); d.close(); S.custList = null; render(); } catch (err) { formError(d, err.message); }
  });
  d.addEventListener('click', async (e) => {
    const o = e.target.closest('[data-cust-order]');
    if (o) { e.preventDefault(); const ord = (S.slOrders || []).find((x) => x.id === o.dataset.custOrder); if (ord) slOrderDialog(ord); return; }
    if (e.target.closest('[data-cust-del]')) {
      if (!(await confirmBox(t('Kunde löschen?'), t('Bestellungen und Rechnungen bleiben erhalten (mit der Adresse von damals).'), t('Löschen'), 'b-fault'))) return;
      try { await api(`sales/customers/${id}`, { method: 'DELETE' }); d.close(); S.custList = null; render(); } catch (err) { formError(d, err.message); }
    }
  });
}

// ================================================================ Lager

function vSalesStock() {
  const title = t('Lager');
  const w = lazy('stockData', 'sales/stock', title);
  if (w) return w;
  const items = S.stockData.items;
  const rows = items.map((x) => `<div class="row sl-srow ${x.low ? 'sl-low' : ''}" data-id="${esc(x.ref)}">
      <div class="c-main"><b>${esc(x.name)}</b><div class="meta">${x.ref.startsWith('p:') ? t('Teil') : t('Datei')}${x.incoming ? ` · ${t('{n} im Druck', { n: x.incoming })}` : ''}${!x.exists ? ` · <span class="warn">${t('gelöscht')}</span>` : ''}</div></div>
      <div><span class="lbl">${t('Bestand')}</span><b class="${x.qty < 0 ? 'warn' : ''}">${x.qty}</b></div>
      <div><span class="lbl">${t('Mindestbestand')}</span>${x.min || '–'}${x.low ? ` <span class="pill pause">${t('knapp')}</span>` : ''}</div>
      <div class="acts"><button class="x" data-stk-delta="${esc(x.ref)}:-1" title="−1">−</button><button class="x" data-stk-delta="${esc(x.ref)}:1" title="+1">+</button><button class="b b-sm" data-stk-edit="${esc(x.ref)}">${t('Ändern')}</button>${x.exists ? `<button class="b b-sm b-go" data-stk-restock="${esc(x.ref)}">${t('Nachdrucken')}</button>` : ''}</div>
    </div>`).join('');
  return `${slHead(title, `<button class="b b-sm" data-stk-moves>${t('Bewegungen')}</button><button class="b b-sm b-go" data-stk-add>${ICON.plus}${t('Teil ins Lager')}</button>`)}
    <p class="meta" style="margin-top:0">${t('Fertig gedruckte Teile auf Vorrat. „Aus dem Lager“ bei einer Bestellung bucht ab, „Nachdrucken“ legt einen Auftrag an und schreibt jedes fertige Stück gut. Mit Mindestbestand wirst du gewarnt.')}</p>
    <div class="list">${items.length ? `<div class="row sl-srow head"><div>${t('Teil')}</div><div>${t('Bestand')}</div><div>${t('Mindestbestand')}</div><div></div></div>${rows}` : `<div class="empty"><h3>${t('Lager ist leer')}</h3><p>${t('Lege Teile an, die du auf Vorrat druckst – z. B. Bestseller.')}</p></div>`}</div>`;
}

function stkEditDialog(ref) {
  const x = ref ? S.stockData.items.find((i) => i.ref === ref) : null;
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${x ? esc(x.name) : t('Teil ins Lager')}</h2>
    ${x ? '' : `<label>${t('Teil oder Datei')}<select name="ref" required>${slRefOptions('')}</select></label>`}
    <div class="two"><label>${t('Bestand (Inventur)')}<input name="set" type="number" value="${x ? x.qty : 0}"></label><label>${t('Mindestbestand')}<input name="min" type="number" min="0" value="${x ? x.min : 0}"></label></div>
    <label>${t('Grund (optional)')}<input name="reason" placeholder="${esc(t('Inventur'))}"></label>
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${x ? `<button type="button" class="b b-fault" data-stk-remove>${t('Aus der Liste nehmen')}</button>` : ''}<span style="flex:1"></span><button type="button" class="b" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`);
  const form = $('form', d);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('sales/stock/adjust', { method: 'POST', body: { ref: x ? ref : form.ref.value, set: form.set.value, min: form.min.value, reason: form.reason.value } });
      d.close(); S.stockData = await api('sales/stock'); render();
    } catch (err) { formError(d, err.message); }
  });
  d.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-stk-remove]')) return;
    try { await api('sales/stock/remove', { method: 'POST', body: { ref } }); d.close(); S.stockData = await api('sales/stock'); render(); } catch (err) { formError(d, err.message); }
  });
}

function stkRestockDialog(ref) {
  const x = S.stockData.items.find((i) => i.ref === ref);
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Nachdrucken: {n}', { n: esc(x?.name || '') })}</h2>
    <div class="two"><label>${t('Stück')}<input name="qty" type="number" min="1" value="${Math.max(1, (x?.min || 0) * 2 - (x?.qty || 0)) || 5}"></label><label>${t('Je Platte')}<input name="perPlate" type="number" min="1" value="1"></label></div>
    <label class="check"><input type="checkbox" name="plan" checked> ${t('Gleich in die Warteschlange einplanen')}</label>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button type="button" class="b" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Auftrag anlegen')}</button></div></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { const r = await api('sales/stock/restock', { method: 'POST', body: { ref, qty: Number(f.qty.value), perPlate: Number(f.perPlate.value), plan: f.plan.checked } }); toast(r.message); d.close(); reload('orders', 'queue'); S.stockData = await api('sales/stock'); render(); } catch (err) { formError(d, err.message); }
  });
}

async function stkMovesDialog() {
  let list = [];
  try { list = await api('sales/stock/moves'); } catch (err) { return toast(err.message, true); }
  openDialog(`<div class="dlg"><h2>${t('Lagerbewegungen')}</h2>
    <table class="ps-items">${list.map((m) => `<tr><td class="meta">${tfmt(m.at)}</td><td>${esc(m.name)}</td><td class="num ${m.delta < 0 ? 'warn' : ''}">${m.delta > 0 ? '+' : ''}${m.delta}</td><td class="num">${m.qty}</td><td class="meta">${esc(m.reason)}</td></tr>`).join('') || `<tr><td>${t('Noch keine Bewegungen')}</td></tr>`}</table>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Schließen')}</button></div></div>`, { wide: true });
}

// ================================================================ Regeln

function vSalesRules() {
  const title = t('Regeln');
  const rules = S.sales?.rules || [];
  const desc = (r) => {
    const w = r.when || {};
    const c = [w.channel ? slCh(w.channel)?.label || w.channel : '', w.text ? t('Artikel enthält „{x}“', { x: w.text }) : '', w.country ? t('Land {x}', { x: w.country }) : '', w.minTotal != null ? t('ab {x}', { x: slMoney(w.minTotal) }) : '', w.maxTotal != null ? t('bis {x}', { x: slMoney(w.maxTotal) }) : '', w.hasNote ? t('mit Nachricht/Personalisierung') : '', w.gift ? t('Geschenk') : ''].filter(Boolean);
    const th = r.then || {};
    const a = [th.tag ? t('Markierung „{x}“', { x: th.tag }) : '', th.hold ? t('anhalten') : '', th.fromStock ? t('aus dem Lager, wenn vorrätig') : '', th.prio ? t('Priorität {x}', { x: ({ 1: t('hoch'), 2: t('normal'), 3: t('niedrig') })[th.prio] }) : '', th.plan === true ? t('gleich einplanen') : th.plan === false ? t('nicht einplanen') : ''].filter(Boolean);
    return `${t('Wenn')} ${c.length ? esc(c.join(' + ')) : t('jede Bestellung')} → ${a.length ? esc(a.join(', ')) : '–'}`;
  };
  const rows = rules.map((r, i) => `<div class="row sl-rrow ${r.enabled ? '' : 'dim'}">
      <div><label class="mod ${r.enabled ? 'on' : ''}"><input type="checkbox" data-rule-on="${r.id}" ${r.enabled ? 'checked' : ''}><span class="sw"></span></label></div>
      <div class="c-main"><b>${esc(r.name)}</b><div class="meta">${desc(r)}</div></div>
      <div class="acts"><button class="x" data-rule-move="${r.id}:-1" ${i ? '' : 'disabled'}>${ICON.up}</button><button class="x" data-rule-move="${r.id}:1" ${i < rules.length - 1 ? '' : 'disabled'}>${ICON.down}</button><button class="b b-sm" data-rule-edit="${r.id}">${t('Ändern')}</button></div>
    </div>`).join('');
  return `${slHead(title, `<button class="b b-sm b-go" data-rule-edit="">${ICON.plus}${t('Neue Regel')}</button>`)}
    <p class="meta" style="margin-top:0">${t('Regeln greifen bei jeder neuen Bestellung, von oben nach unten. Beispiele: Bestellungen mit Personalisierung anhalten und markieren, Bestseller aus dem Lager nehmen, Expressbestellungen mit hoher Priorität einplanen.')}</p>
    <div class="list">${rows || `<div class="empty"><h3>${t('Noch keine Regeln')}</h3></div>`}</div>`;
}

function ruleDialog(id) {
  const r = (S.sales?.rules || []).find((x) => x.id === id) || { name: '', enabled: true, when: {}, then: {} };
  const w = r.when || {};
  const th = r.then || {};
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${id ? t('Regel ändern') : t('Neue Regel')}</h2>
    <label>${t('Name')}<input name="name" required value="${esc(r.name)}" placeholder="${esc(t('z. B. Personalisierte Bestellungen prüfen'))}"></label>
    <fieldset><legend>${t('Wenn …')}</legend>
      <div class="two"><label>${t('Kanal')}<select name="channel"><option value="">${t('alle')}</option>${slChannels().map((c) => `<option value="${esc(c.id)}" ${w.channel === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
      <label>${t('Artikel/SKU enthält')}<input name="text" value="${esc(w.text || '')}"></label></div>
      <div class="three"><label>${t('Land')}<input name="country" value="${esc(w.country || '')}" placeholder="${esc(t('z. B. DE oder !DE'))}"></label><label>${t('Betrag ab')}<input name="minTotal" inputmode="decimal" value="${w.minTotal ?? ''}"></label><label>${t('Betrag bis')}<input name="maxTotal" inputmode="decimal" value="${w.maxTotal ?? ''}"></label></div>
      <label class="check"><input type="checkbox" name="hasNote" ${w.hasNote ? 'checked' : ''}> ${t('Nachricht vom Käufer oder Personalisierung vorhanden')}</label>
      <label class="check"><input type="checkbox" name="gift" ${w.gift ? 'checked' : ''}> ${t('Als Geschenk bestellt')}</label>
    </fieldset>
    <fieldset><legend>${t('… dann')}</legend>
      <label>${t('Markierung')}<input name="tag" value="${esc(th.tag || '')}" placeholder="${esc(t('z. B. Prüfen, Express'))}"></label>
      <label class="check"><input type="checkbox" name="hold" ${th.hold ? 'checked' : ''}> ${t('Anhalten (kein Auftrag, bis du „Weiter“ klickst)')}</label>
      <label class="check"><input type="checkbox" name="fromStock" ${th.fromStock ? 'checked' : ''}> ${t('Aus dem Lager nehmen, wenn alles vorrätig ist')}</label>
      <div class="two"><label>${t('Priorität des Auftrags')}<select name="prio"><option value="">${t('unverändert')}</option><option value="1" ${th.prio === 1 ? 'selected' : ''}>${t('hoch')}</option><option value="2" ${th.prio === 2 ? 'selected' : ''}>${t('normal')}</option><option value="3" ${th.prio === 3 ? 'selected' : ''}>${t('niedrig')}</option></select></label>
      <label>${t('Einplanen')}<select name="plan"><option value="">${t('wie beim Kanal eingestellt')}</option><option value="true" ${th.plan === true ? 'selected' : ''}>${t('gleich einplanen')}</option><option value="false" ${th.plan === false ? 'selected' : ''}>${t('nicht einplanen')}</option></select></label></div>
    </fieldset>
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${id ? `<button type="button" class="b b-fault" data-rule-del>${t('Löschen')}</button>` : ''}<span style="flex:1"></span><button type="button" class="b" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`, { wide: true });
  const form = $('form', d);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      name: form.name.value, enabled: r.enabled,
      when: { channel: form.channel.value, text: form.text.value, country: form.country.value, minTotal: form.minTotal.value === '' ? null : numIn(form.minTotal.value), maxTotal: form.maxTotal.value === '' ? null : numIn(form.maxTotal.value), hasNote: form.hasNote.checked, gift: form.gift.checked },
      then: { tag: form.tag.value, hold: form.hold.checked, fromStock: form.fromStock.checked, prio: form.prio.value ? Number(form.prio.value) : null, plan: form.plan.value === '' ? null : form.plan.value === 'true' },
    };
    try { await api(id ? `sales/rules/${id}` : 'sales/rules', { method: id ? 'PUT' : 'POST', body }); d.close(); reload('sales'); } catch (err) { formError(d, err.message); }
  });
  d.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-rule-del]')) return;
    try { await api(`sales/rules/${id}`, { method: 'DELETE' }); d.close(); reload('sales'); } catch (err) { formError(d, err.message); }
  });
}

// ================================================================ Firma & Belege

function vSalesSet() {
  const title = t('Firma & Belege');
  const v = S.invSet;
  if (!v) return `${slHead(title)}<div class="empty">${t('Lade …')}</div>`;
  const c = v.company;
  const s = v.settings;
  const dv = s.datev;
  const k = S.sales?.dhl || {};
  const inp = (n, l, val, extra = '') => `<label>${t(l)}<input name="${n}" value="${esc(val ?? '')}" ${extra}></label>`;
  return `${slHead(title)}
    <article class="card sl-chan"><h3>${t('Firma')}</h3>
      <p class="meta">${t('Diese Angaben stehen auf Rechnungen, Lieferscheinen und als Absender auf DHL-Etiketten.')}</p>
      <form class="dlg sl-form" data-form="company">
        <div class="grid2">${inp('name', 'Firma / Name', c.name)}${inp('owner', 'Inhaber/in', c.owner)}${inp('street', 'Straße und Nr.', c.street)}${inp('zip', 'PLZ', c.zip)}${inp('city', 'Ort', c.city)}${inp('country', 'Land', c.country, 'maxlength="2"')}${inp('email', 'E-Mail', c.email)}${inp('phone', 'Telefon', c.phone)}${inp('web', 'Webseite', c.web)}${inp('taxNo', 'Steuernummer', c.taxNo)}${inp('vatId', 'USt-IdNr.', c.vatId)}${inp('bankName', 'Bank', c.bankName)}${inp('iban', 'IBAN', c.iban)}${inp('bic', 'BIC', c.bic)}</div>
        <label class="check"><input type="checkbox" name="smallBusiness" ${c.smallBusiness ? 'checked' : ''}> ${t('Kleinunternehmer nach § 19 UStG (keine Umsatzsteuer auf Rechnungen)')}</label>
        <div class="dlg-actions" style="justify-content:flex-start"><button class="b b-go">${t('Speichern')}</button></div>
      </form></article>
    <article class="card sl-chan"><h3>${t('Rechnungen')}</h3>
      <form class="dlg sl-form" data-form="settings">
        <div class="grid2">${inp('numberFormat', 'Rechnungsnummer', s.numberFormat)}${inp('deliveryFormat', 'Lieferscheinnummer', s.deliveryFormat)}
          <label>${t('Standard-Steuersatz')}<select name="taxRate">${[19, 7, 0].map((r) => `<option value="${r}" ${s.taxRate === r ? 'selected' : ''}>${r} %</option>`).join('')}</select></label>
          ${inp('dueDays', 'Zahlungsziel (Tage)', s.dueDays, 'type="number" min="0"')}</div>
        <p class="meta">${t('Platzhalter: {JJJJ} Jahr, {MM} Monat, {NNNN} fortlaufende Nummer (Anzahl N = Stellen). Mit Jahr im Format beginnt der Zähler jedes Jahr neu. Nächste Nummer: {n}', { n: `<b>${esc(v.next)}</b>` })}</p>
        <label>${t('Zahlungsbedingungen (bei offenen Rechnungen)')}<input name="paymentTerms" value="${esc(s.paymentTerms)}" placeholder="${esc(t('z. B. Zahlbar ohne Abzug innerhalb von 14 Tagen.'))}"></label>
        <label>${t('Einleitungstext')}<input name="intro" value="${esc(s.intro)}"></label>
        <label>${t('Schlusstext')}<input name="outro" value="${esc(s.outro)}"></label>
        <label>${t('Rechnungen für Bestellungen')}<select name="autoInvoice">
          <option value="off" ${s.autoInvoice === 'off' ? 'selected' : ''}>${t('von Hand erstellen')}</option>
          <option value="draft" ${s.autoInvoice === 'draft' ? 'selected' : ''}>${t('Entwurf bei Eingang der Bestellung anlegen')}</option>
          <option value="ship" ${s.autoInvoice === 'ship' ? 'selected' : ''}>${t('beim Versenden automatisch festschreiben')}</option></select></label>
        <label class="check"><input type="checkbox" name="xrechnung" ${s.xrechnung ? 'checked' : ''}> ${t('Zu jeder Rechnung zusätzlich eine XRechnung-Datei erzeugen (sonst nur bei Firmenkunden)')}</label>
        <p class="meta">${t('Jedes PDF enthält die Rechnungsdaten als E-Rechnung (Factur-X/ZUGFeRD, Profil EN 16931). Festgeschriebene Rechnungen sind unveränderbar und über eine Hash-Kette gesichert. Ich bin kein Steuerberater – lass die Einstellungen einmal von deinem Steuerberater prüfen.')}</p>
        <div class="dlg-actions" style="justify-content:flex-start"><button class="b b-go">${t('Speichern')}</button><a class="b" href="api/sales/invoices/procedure">${t('Verfahrensdokumentation (Vorlage)')}</a></div>
      </form></article>
    <article class="card sl-chan"><h3>DATEV</h3>
      <form class="dlg sl-form" data-form="datev">
        <div class="grid2">
          <label>${t('Kontenrahmen')}<select name="skr"><option value="03" ${dv.skr === '03' ? 'selected' : ''}>SKR 03</option><option value="04" ${dv.skr === '04' ? 'selected' : ''}>SKR 04</option></select></label>
          ${inp('consultant', 'Beraternummer', dv.consultant)}${inp('client', 'Mandantennummer', dv.client)}${inp('fyStart', 'Beginn Wirtschaftsjahr (MM-TT)', dv.fyStart)}
          ${inp('debtor', 'Debitorenkonto (Sammelkonto)', dv.debtor)}${inp('revenue19', 'Erlöskonto 19 %', dv.revenue19, `placeholder="${esc(v.defaults.revenue19)}"`)}${inp('revenue7', 'Erlöskonto 7 %', dv.revenue7, `placeholder="${esc(v.defaults.revenue7)}"`)}${inp('revenueSmall', 'Erlöskonto Kleinunternehmer', dv.revenueSmall, `placeholder="${esc(v.defaults.revenueSmall)}"`)}
        </div>
        <p class="meta">${t('Leere Konten = Standard des Kontenrahmens. Am besten mit dem Steuerberater abstimmen.')}</p>
        <div class="dlg-actions" style="justify-content:flex-start"><button class="b b-go">${t('Speichern')}</button></div>
      </form></article>
    <article class="card sl-chan"><div class="bar-row" style="margin:0"><h3 style="margin:0">${t('DHL-Versandetiketten')}</h3>
      <label class="mod ${k.enabled ? 'on' : ''}" style="margin-left:auto"><input type="checkbox" data-dhl-enable ${k.enabled ? 'checked' : ''}><span class="sw"></span><span class="mt"><b>${k.enabled ? t('An') : t('Aus')}</b></span></label></div>
      <p class="meta">${t('Etiketten direkt aus der Bestellung erstellen (DHL Parcel DE Shipping API). Du brauchst einen API-Key aus dem DHL Developer Portal und für echte Etiketten einen DHL-Geschäftskundenzugang (Benutzer, Passwort, EKP). Zum Ausprobieren den Sandbox-Modus nutzen – dafür reicht der API-Key.')}</p>
      <form class="dlg sl-form" data-form="dhl">
        <label class="check"><input type="checkbox" name="sandbox" ${k.sandbox ? 'checked' : ''}> ${t('Sandbox (Test – Etiketten sind nicht gültig)')}</label>
        <div class="grid2">${inp('apiKey', 'API-Key (Developer Portal)', k.apiKey, 'type="password" autocomplete="off"')}${inp('user', 'Benutzer Geschäftskundenportal', k.user, 'autocomplete="off"')}${inp('password', 'Passwort', k.password, 'type="password" autocomplete="off"')}${inp('ekp', 'EKP (10-stellige Kundennummer)', k.ekp, 'inputmode="numeric"')}${inp('participation', 'Teilnahme (meist 01)', k.participation, 'maxlength="2"')}
          <label>${t('Produkt (national)')}<select name="product">${(k.products || []).filter((p) => p.value !== 'V53WPAK').map((p) => `<option value="${esc(p.value)}" ${k.product === p.value ? 'selected' : ''}>${esc(t(p.label))}</option>`).join('')}</select></label>
          ${inp('weightG', 'Standardgewicht (g)', k.weightG, 'type="number" min="10"')}${inp('printFormat', 'Druckformat (optional)', k.printFormat, 'placeholder="910-300-700"')}</div>
        <label class="check"><input type="checkbox" name="notifyBuyer" ${k.notifyBuyer ? 'checked' : ''}> ${t('E-Mail des Käufers an DHL übergeben (Paketankündigung) – nur, wenn deine Datenschutzerklärung das abdeckt')}</label>
        <div class="dlg-actions" style="justify-content:flex-start"><button class="b b-go">${t('Speichern')}</button><button type="button" class="b" data-dhl-test>${t('Verbindung testen')}</button></div>
      </form></article>`;
}

// ================================================================ Ereignisse

VIEW_FN.salesinv = vSalesInv;
VIEW_FN.salescust = vSalesCust;
VIEW_FN.salesstock = vSalesStock;
VIEW_FN.salesrules = vSalesRules;
VIEW_FN.salesset = vSalesSet;

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-inv-filter],[data-inv-act],[data-inv-open],[data-inv-final],[data-inv-paid],[data-inv-cancel],[data-cust-open],[data-cust-new],[data-stk-delta],[data-stk-edit],[data-stk-add],[data-stk-restock],[data-stk-moves],[data-rule-edit],[data-rule-move],[data-dhl-test],[data-sl-invedit]');
  if (!el) return;
  const ds = el.dataset;
  if (ds.invOpen !== undefined && e.target.closest('button,a') && e.target.closest('button,a') !== el) return;
  if (ds.invFilter !== undefined) { S.invFilter = ds.invFilter; return render(); }
  if (ds.invAct === 'new') { const dr = await run(() => api('sales/invoices/drafts', { method: 'POST', body: {} })); if (dr) { invReload(); invDraftDialog(dr.id); } return; }
  if (ds.invAct === 'export') return invExportDialog();
  if (ds.invAct === 'verify') { S.slVerify = await run(() => api('sales/invoices/verify')); return render(); }
  if (ds.invOpen) {
    if (ds.draft === '1') return invDraftDialog(ds.invOpen);
    const r = S.invList?.records.find((x) => x.id === ds.invOpen);
    if (r) invRecordDialog(r);
    return;
  }
  if (ds.slInvedit) { closeAll(); return invDraftDialog(ds.slInvedit); }
  if (ds.invFinal) {
    if (!(await confirmBox(t('Rechnung festschreiben?'), t('Die Rechnung bekommt die Nummer {n} und lässt sich danach nicht mehr ändern oder löschen – nur noch stornieren.', { n: S.invSet?.next || '' }), t('Festschreiben'), 'b-go'))) return;
    const r = await run(() => api(`sales/invoices/drafts/${ds.invFinal}/finalize`, { method: 'POST' }));
    if (r) { toast(t('Rechnung {n} festgeschrieben', { n: r.number })); window.open(`api/sales/invoices/${r.id}/pdf`, '_blank'); invReload(); }
    return;
  }
  if (ds.invPaid) {
    const [id, v] = ds.invPaid.split(':');
    if (await run(() => api(`sales/invoices/${id}/paid`, { method: 'POST', body: { paid: v === '1', how: 'Zahlungseingang' } }), t('Gespeichert'))) { closeAll(); invReload(); }
    return;
  }
  if (ds.invCancel) {
    const r = S.invList?.records.find((x) => x.id === ds.invCancel);
    const reason = '<label style="display:flex;flex-direction:column;gap:4px;margin-top:8px">' + esc(t('Grund (steht auf der Stornorechnung)')) + '<input id="inv-cancel-reason" class="in"></label>';
    if (!(await confirmBox(t('Rechnung {n} stornieren?', { n: r?.number || '' }), t('Es wird eine Stornorechnung mit eigener Nummer erstellt, die die Rechnung vollständig aufhebt. Danach kannst du bei Bedarf eine neue Rechnung erstellen.'), t('Stornorechnung erstellen'), 'b-fault', reason))) return;
    const why = document.getElementById('inv-cancel-reason')?.value || '';
    const st = await run(() => api(`sales/invoices/${ds.invCancel}/cancel`, { method: 'POST', body: { reason: why } }));
    if (st) { toast(t('Stornorechnung {n} erstellt', { n: st.number })); closeAll(); window.open(`api/sales/invoices/${st.id}/pdf`, '_blank'); invReload(); }
    return;
  }
  if (ds.custOpen) return custDialog(ds.custOpen);
  if (ds.custNew !== undefined) return custDialog(null);
  if (ds.stkDelta) {
    const i = ds.stkDelta.lastIndexOf(':');
    const r = await run(() => api('sales/stock/adjust', { method: 'POST', body: { ref: ds.stkDelta.slice(0, i), delta: Number(ds.stkDelta.slice(i + 1)) } }));
    if (r) { S.stockData = { ...S.stockData, items: r }; render(); }
    return;
  }
  if (ds.stkEdit) return stkEditDialog(ds.stkEdit);
  if (ds.stkAdd !== undefined) return stkEditDialog(null);
  if (ds.stkRestock) return stkRestockDialog(ds.stkRestock);
  if (ds.stkMoves !== undefined) return stkMovesDialog();
  if (ds.ruleEdit !== undefined) return ruleDialog(ds.ruleEdit || null);
  if (ds.ruleMove) { const [id, dir] = ds.ruleMove.split(':'); await run(() => api(`sales/rules/${id}/move`, { method: 'POST', body: { dir: Number(dir) } })); return reload('sales'); }
  if (ds.dhlTest !== undefined) {
    const form = $('form.sl-form[data-form="dhl"]');
    try { await api('sales/dhl', { method: 'PUT', body: dhlBody(form) }); } catch (err) { return toast(err.message, true); }
    const r = await run(() => api('sales/dhl/test', { method: 'POST' }));
    if (r) toast(r.warnings?.length ? `${t('Verbindung klappt')} – ${r.warnings.join(' · ')}` : t('Verbindung klappt'));
    return reload('sales');
  }
});

document.addEventListener('input', (e) => {
  if (e.target.matches('[data-inv-search]')) { S.invQ = e.target.value; render(); }
  if (e.target.matches('[data-cust-search]')) { S.custQ = e.target.value; render(); }
});

document.addEventListener('change', async (e) => {
  const on1 = e.target.closest('[data-rule-on]');
  if (on1) { const r = (S.sales?.rules || []).find((x) => x.id === on1.dataset.ruleOn); if (r) await run(() => api(`sales/rules/${r.id}`, { method: 'PUT', body: { ...r, enabled: on1.checked } })); return reload('sales'); }
  const dh = e.target.closest('[data-dhl-enable]');
  if (dh) { await run(() => api('sales/dhl', { method: 'PUT', body: { enabled: dh.checked } }), dh.checked ? t('DHL eingeschaltet') : t('DHL ausgeschaltet')); return reload('sales'); }
});

function dhlBody(f) {
  return { sandbox: f.sandbox.checked, apiKey: f.apiKey.value, user: f.user.value, password: f.password.value, ekp: f.ekp.value, participation: f.participation.value, product: f.product.value, weightG: Number(f.weightG.value), printFormat: f.printFormat.value, notifyBuyer: f.notifyBuyer.checked };
}

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form.sl-form');
  if (!f) return;
  e.preventDefault();
  const kind = f.dataset.form;
  const val = (n) => f[n]?.value;
  try {
    if (kind === 'company') S.invSet = await api('sales/invoices/company', { method: 'PUT', body: { ...Object.fromEntries(['name', 'owner', 'street', 'zip', 'city', 'country', 'email', 'phone', 'web', 'taxNo', 'vatId', 'bankName', 'iban', 'bic'].map((k) => [k, val(k)])), smallBusiness: f.smallBusiness.checked } });
    if (kind === 'settings') S.invSet = await api('sales/invoices/settings', { method: 'PUT', body: { ...Object.fromEntries(['numberFormat', 'deliveryFormat', 'paymentTerms', 'intro', 'outro', 'autoInvoice'].map((k) => [k, val(k)])), taxRate: Number(val('taxRate')), dueDays: Number(val('dueDays')), xrechnung: f.xrechnung.checked } });
    if (kind === 'datev') S.invSet = await api('sales/invoices/settings', { method: 'PUT', body: { datev: Object.fromEntries(['skr', 'consultant', 'client', 'fyStart', 'debtor', 'revenue19', 'revenue7', 'revenueSmall'].map((k) => [k, val(k)])) } });
    if (kind === 'dhl') { await api('sales/dhl', { method: 'PUT', body: dhlBody(f) }); reload('sales'); }
    toast(t('Gespeichert'));
    render();
  } catch (err) { toast(err.message, true); }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const row = e.target.closest?.('[data-inv-open],[data-cust-open]');
  if (row && e.target === row) row.click();
});

/* PrintDock – Shop im Druckportal (ab Portal 1.7): Bestellungen, Artikel mit Varianten und Bestand, Versand & Zahlung.
   „Nachdrucken“ legt einen Lager-Auftrag an; jedes fertige Stück zählt den Bestand im Portal hoch. */

const psOn = () => ptOn() && S.portal?.shop?.supported !== false;
// ab Portal 1.8 werden Shop-Artikel unter Geschäft → Artikel gepflegt und Shop-Bestellungen laufen als Verkauf
const psArticles = () => (S.portal?.state?.features || []).includes('pd_articles') && on('sales');
{
  const g = NAV_ALL.find((x) => x.g === 'portal');
  g.v.splice(g.v.findIndex((v) => v[0] === 'pinbox') + 1, 0, ['pshop', 'Shop-Bestellungen', null, null, psOn]);
  const i = g.v.findIndex((v) => v[0] === 'pmat');
  g.v.splice(i, 0, ['partikel', 'Shop-Artikel', null, 'Portal einrichten', () => psOn() && !psArticles()], ['pversand', 'Versand & Zahlung', null, 'Portal einrichten', psOn]);
}
Object.assign(S, { psData: null, psOrders: null, psFilter: 'versenden', psEdit: null, psDraft: null, psvDraft: {} });

// Menü: neue Shop-Bestellungen
{
  const base = badges;
  badges = function () {
    const b = base();
    const n = S.portal?.shop?.unseen || 0;
    if (n) b.pshop = `<span class="badge pt-badge">${n}</span>`;
    return b;
  };
}

const PS_STATUS = { offen: ['Wartet auf Zahlung', 'pause'], bezahlt: ['Bezahlt', 'ok'], versendet: ['Versendet', 'run'], abgeholt: ['Abgeholt', 'done'], storniert: ['Storniert', 'storno'], abgelaufen: ['Abgelaufen', 'storno'] };
const psPill = (o) => { const [l, c] = PS_STATUS[o.status] || [o.status, '']; return `<span class="pill pt-st ${c}">${esc(t(l))}</span>`; };
const PS_FILTER = [
  ['versenden', 'Zu versenden', 'bezahlt'],
  ['offen', 'Warten auf Zahlung', 'offen'],
  ['fertig', 'Versendet', 'versendet,abgeholt'],
  ['alle', 'Alle', ''],
];
const psStockCls = (v) => (v.stock <= 0 ? 'aus' : v.stock <= v.min_stock ? 'knapp' : 'da');
const psNum = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
const psParse = (v) => Number(String(v ?? '').replace(/\s|€|g/g, '').replace(',', '.')) || 0;
const psPay = (o) => (o.pay_method === 'paypal' ? 'PayPal' : t('Überweisung'));
const psItemsText = (o) => (o.items || []).map((it) => `${it.qty} × ${it.name}${it.variant && it.variant !== 'Standard' ? ` (${it.variant})` : ''}`).join(', ');

async function psLoad(force = false) {
  if (force || !S.psData) S.psData = await api('portal/shop');
}

// ================================================================ Shop-Bestellungen

function vPShop() {
  const title = t('Shop-Bestellungen');
  if (!S.psOrders) {
    if (S.pBusy.psoErr) return ptErrBox('pso', title);
    ptEnsure('pso', async () => { S.pBusy.psoErr = null; S.psOrders = await api('portal/shop/orders'); });
    return ptLoading(title);
  }
  const all = S.psOrders.orders || [];
  const f = PS_FILTER.find((x) => x[0] === S.psFilter) || PS_FILTER[0];
  const want = f[2] ? f[2].split(',') : null;
  const list = all.filter((o) => !want || want.includes(o.status));
  const cnt = (st) => all.filter((o) => st.split(',').includes(o.status)).length;
  const chips = PS_FILTER.map(([k, l, st]) => { const n = st ? cnt(st) : 0; return `<button class="chip" data-ps-filter="${k}" aria-pressed="${S.psFilter === k}">${esc(t(l))}${n && k !== 'fertig' ? ` <b>${n}</b>` : ''}</button>`; }).join('');
  const rows = list.map((o) => {
    let act = '';
    if (o.status === 'bezahlt') act = o.delivery === 'versand' ? `<button class="b b-sm b-go" data-ps-ship="${o.id}">${t('Versendet + Sendungsnr.')}</button>` : `<button class="b b-sm b-go" data-ps-st="${o.id}:abgeholt">${t('Abgeholt')}</button>`;
    else if (o.status === 'offen' && o.pay_method === 'ueberweisung') act = `<button class="b b-sm" data-ps-st="${o.id}:bezahlt">${t('Als bezahlt markieren')}</button>`;
    const sub = o.status === 'offen' ? `${psPay(o)} · ${t('reserviert bis {d}', { d: tfmt(o.reserved_until) })}` : psPay(o);
    return `<div class="row ps-orow ${o.unseen ? 'pt-unseen pt-ev-ok' : ''} ${['storniert', 'abgelaufen'].includes(o.status) ? 'dim' : ''}" data-ps-open="${o.id}" tabindex="0" role="button">
      <div><span class="lbl">${t('Nr')}</span><b class="vl ps-nr">${esc(o.number)}</b><div class="meta">${tfmt(o.created_at)}</div></div>
      <div class="c-main"><b>${esc(o.customer?.name || '–')}</b><div class="meta">${esc(psItemsText(o))}</div></div>
      <div><span class="lbl">${t('Betrag')}</span><b>${money(o.total)}</b><div class="meta">${esc(o.delivery === 'abholung' ? t('Abholung') : o.ship_name || t('Versand'))}</div></div>
      <div><span class="lbl">${t('Status')}</span>${psPill(o)}<div class="meta">${esc(sub)}</div></div>
      <div class="acts">${act}</div>
    </div>`;
  }).join('');
  const toShip = all.filter((o) => o.status === 'bezahlt' && o.delivery === 'versand');
  const low = S.portal?.shop?.low || [];
  const unseen = all.filter((o) => o.unseen).length;
  return `${ptHead(title, `${toShip.length ? `<button class="b b-sm" data-ps-act="packlist">${t('Packzettel für alle „zu versenden“')}</button>` : ''}${unseen ? `<button class="b b-sm" data-ps-act="seenAll">${ICON.check}${t('Alle als gesehen markieren')}</button>` : ''}<button class="b b-sm" data-ps-act="reloadOrders">${t('Aktualisieren')}</button>`)}
    <div class="chips pt-chips">${chips}</div>
    <div class="list">${list.length ? `<div class="row ps-orow head"><div>${t('Nr')}</div><div>${t('Kunde und Artikel')}</div><div>${t('Betrag')}</div><div>${t('Status')}</div><div></div></div>${rows}`
      : `<div class="empty"><h3>${t('Keine Bestellungen')}</h3><p>${S.psFilter === 'versenden' ? t('Gerade ist nichts zu versenden. Neue bezahlte Bestellungen meldet PrintDock über deine Benachrichtigungen.') : t('In dieser Auswahl gibt es nichts.')}</p></div>`}</div>
    ${low.length ? `<div class="ps-low"><b aria-hidden="true">!</b><span><b>${t('Bestand knapp:')}</b> ${low.map((x) => `${esc(x.name)}${x.variant !== 'Standard' ? ` ${esc(x.variant)}` : ''} (${x.stock})`).join(', ')}. <a href="#" data-view="partikel">${t('Nachdrucken …')}</a></span></div>` : ''}`;
}

function psOrderDialog(o) {
  const c = o.customer || {};
  const items = (o.items || []).map((it) => `<tr><td>${it.qty} ×</td><td>${esc(it.name)}${it.variant && it.variant !== 'Standard' ? ` <span class="meta">(${esc(it.variant)})</span>` : ''}</td><td class="num">${money(it.price * it.qty)}</td></tr>`).join('');
  const log = (o.log || []).map((l) => `<li><span class="meta">${tfmt(l.at)}</span> ${l.status ? `<b>${esc(t((PS_STATUS[l.status] || [l.status])[0]))}</b>` : ''} ${esc(l.note || '')}</li>`).join('');
  const btns = [];
  if (['offen', 'abgelaufen'].includes(o.status)) btns.push(`<button type="button" class="b" data-ps-st="${o.id}:bezahlt">${t('Als bezahlt markieren')}</button>`);
  if (o.status === 'bezahlt') btns.push(o.delivery === 'versand' ? `<button type="button" class="b b-go" data-ps-ship="${o.id}">${t('Versendet + Sendungsnr.')}</button>` : `<button type="button" class="b b-go" data-ps-st="${o.id}:abgeholt">${t('Abgeholt')}</button>`);
  if (['offen', 'bezahlt'].includes(o.status)) btns.push(`<button type="button" class="b b-fault" data-ps-st="${o.id}:storniert">${t('Stornieren')}</button>`);
  openDialog(`<div class="dlg ps-odlg">
    <h2>${esc(o.number)} ${psPill(o)}</h2>
    <div class="two">
      <div><b>${esc(c.name || '')}</b><br><a href="mailto:${esc(c.email || '')}">${esc(c.email || '')}</a>${o.delivery === 'versand' ? `<br>${esc(c.street || '')}<br>${esc(`${c.zip || ''} ${c.city || ''}`)}` : `<br>${t('Abholung')}`}</div>
      <div><span class="meta">${t('Bestellt')}</span> ${tfmt(o.created_at)}<br><span class="meta">${t('Bezahlt')}</span> ${o.paid_at ? `${tfmt(o.paid_at)} · ${psPay(o)}` : `– (${psPay(o)})`}${o.tracking ? `<br><span class="meta">${t('Sendungsnummer')}</span> <b>${esc(o.tracking)}</b>` : ''}</div>
    </div>
    <table class="ps-items">${items}<tr><td></td><td>${esc(o.delivery === 'abholung' ? t('Abholung') : `${t('Versand')} · ${o.ship_name || ''} (${Math.round(o.weight_g || 0)} g)`)}</td><td class="num">${money(o.ship_price)}</td></tr><tr class="sum"><td></td><td>${t('Gesamt')}</td><td class="num">${money(o.total)}</td></tr></table>
    ${o.note ? `<p class="ps-note">✉ ${esc(o.note)}</p>` : ''}
    ${log ? `<details><summary>${t('Verlauf')}</summary><ul class="ps-log">${log}</ul></details>` : ''}
    <div class="dlg-actions"><a class="b" href="${esc(o.status_url)}" target="_blank" rel="noopener">${t('Kundenseite')} ↗</a><span style="flex:1"></span>${btns.join('')}<button class="b" type="button" data-close>${t('Schließen')}</button></div></div>`, { wide: true });
}

function psShipDialog(o) {
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('{nr} versendet', { nr: esc(o.number) })}</h2>
    <p class="meta">${esc(o.customer?.name || '')} · ${esc(psItemsText(o))}</p>
    <label>${t('Sendungsnummer (optional)')}<input name="tracking" value="${esc(o.tracking || '')}" autocomplete="off"></label>
    <label class="check"><input type="checkbox" name="notify" checked> ${t('Kunde per Mail informieren')}</label>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Versendet')}</button></div></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await psSetStatus(o.id, 'versendet', { tracking: e.target.tracking.value.trim(), notify: e.target.notify.checked });
      d.close();
    } catch (err) { formError(d, err.message); }
  });
}

async function psSetStatus(id, status, extra = {}) {
  const r = await api(`portal/shop/orders/${id}/status`, { method: 'POST', body: { status, ...extra } });
  toast(r.message || t('Gespeichert'));
  const i = (S.psOrders?.orders || []).findIndex((x) => x.id === Number(id));
  if (i >= 0 && r.order) S.psOrders.orders[i] = r.order;
  reload('portal');
  render();
  return r;
}

function psPacklist() {
  const list = (S.psOrders?.orders || []).filter((o) => o.status === 'bezahlt' && o.delivery === 'versand');
  const w = window.open('', '_blank');
  if (!w) return toast(t('Bitte Pop-ups für PrintDock erlauben.'), true);
  const page = list.map((o) => `<section><h2>${esc(o.number)}</h2><p class="to"><b>${esc(o.customer?.name || '')}</b><br>${esc(o.customer?.street || '')}<br>${esc(`${o.customer?.zip || ''} ${o.customer?.city || ''}`)}</p>
    <table>${(o.items || []).map((it) => `<tr><td class="q">${it.qty} ×</td><td>${esc(it.name)}${it.variant && it.variant !== 'Standard' ? ` (${esc(it.variant)})` : ''}</td><td class="c">☐</td></tr>`).join('')}</table>
    <p class="m">${esc(o.ship_name || '')} · ${Math.round(o.weight_g || 0)} g ${t('Ware')} · ${t('bezahlt')} ${tfmt(o.paid_at)} · ${psPay(o)}</p>${o.note ? `<p class="m">✉ ${esc(o.note)}</p>` : ''}</section>`).join('');
  w.document.write(`<!doctype html><meta charset="utf-8"><title>${t('Packzettel')}</title><style>body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#111}section{border:1px solid #999;border-radius:8px;padding:14px 18px;margin:0 0 16px;break-inside:avoid}h2{margin:0 0 8px;font:700 18px ui-monospace,monospace}.to{font-size:16px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #ddd;padding:6px 4px}.q{width:3em;font-weight:700}.c{width:2em;text-align:center;font-size:18px}.m{color:#555;font-size:12px;margin:8px 0 0}</style>${page}<script>print()<\/script>`);
  w.document.close();
}

// ================================================================ Shop-Artikel

function vPArtikel() {
  if (S.psEdit) return vPArtikelEdit();
  const title = t('Shop-Artikel');
  if (!S.psData) {
    if (S.pBusy.psdErr) return ptErrBox('psd', title);
    ptEnsure('psd', async () => { S.pBusy.psdErr = null; await psLoad(true); });
    return ptLoading(title);
  }
  const D = S.psData;
  const items = D.items || [];
  const vars = items.flatMap((it) => it.variants.map((v) => ({ ...v, vis: it.visible })));
  const low = vars.filter((v) => v.vis && v.stock > 0 && v.stock <= v.min_stock).length;
  const out = vars.filter((v) => v.vis && v.stock <= 0).length;
  const sold = items.reduce((a, it) => a + (it.sold30 || 0), 0);
  const on = D.settings?.shop_on;
  const rows = items.map((it) => {
    const chips = it.variants.map((v) => `<span class="ps-chip ${psStockCls(v)}" title="${esc(t('Meldebestand {n}', { n: v.min_stock }))}${v.lager?.length ? ` · ${esc(t('{n} im Druck', { n: v.lager.reduce((a, l) => a + l.open, 0) }))}` : ''}">${v.color ? `<i style="background:${esc(v.color)}"></i>` : ''}${esc(v.name)} ${v.stock}${v.lager?.length ? ' ⟳' : ''}</span>`).join('');
    return `<div class="row ps-arow ${it.visible ? '' : 'dim'}">
      <div class="ps-thumb">${it.image_urls?.[0] ? `<img src="${esc(it.image_urls[0])}" alt="" loading="lazy">` : `<i style="background:${esc(it.variants[0]?.color || 'var(--panel2)')}"></i>`}</div>
      <div class="c-main"><b>${esc(it.name)}</b><div class="meta">${esc([it.nr, it.category].filter(Boolean).join(' · '))}</div></div>
      <div><span class="lbl">${t('Varianten · Bestand')}</span><div class="ps-chips">${chips}</div></div>
      <div><span class="lbl">${t('Preis')}</span><b>${money(it.price)}</b></div>
      <div><span class="lbl">${t('Verkauft (30 Tage)')}</span>${it.sold30 || 0}</div>
      <div><span class="lbl">${t('Im Shop')}</span><label class="tgl" title="${esc(t('Im Shop anzeigen'))}"><input type="checkbox" data-ps-vis="${it.id}" ${it.visible ? 'checked' : ''}><span class="sw"></span></label></div>
      <div class="acts"><button class="b b-sm" data-ps-restock="${it.id}">${t('Nachdrucken')}</button><button class="b b-sm" data-ps-edit="${it.id}">${ICON.edit}${t('Bearbeiten')}</button></div>
    </div>`;
  }).join('');
  return `${ptHead(title, `<label class="ps-onoff" title="${esc(t('Shop für Kunden öffnen oder schließen'))}"><span>${on ? t('Shop ist offen') : t('Shop ist geschlossen')}</span><span class="tgl"><input type="checkbox" data-ps-shopon ${on ? 'checked' : ''}><span class="sw"></span></span></label><a class="b b-sm" href="${esc(D.page || '#')}" target="_blank" rel="noopener">${t('Shop öffnen')} ↗</a><button class="b b-sm b-go" data-ps-edit="new">${ICON.plus}${t('Artikel anlegen')}</button>`)}
    ${!D.legal?.aktiv ? '' : D.legal.fehlt?.length ? `<p class="pt-warn">${t('Für AGB und Widerrufsbelehrung fehlen noch: {f}', { f: esc(D.legal.fehlt.join(', ')) })} <a href="#" data-view="plegal">${t('Rechtliches')}</a></p>` : ''}
    ${!D.paypal_ready && D.settings?.shop_paypal ? `<p class="pt-warn">${t('PayPal ist noch nicht eingerichtet – Kunden können nur per Überweisung zahlen.')} <a href="#" data-view="pversand">${t('Versand & Zahlung')}</a></p>` : ''}
    <div class="strip pt-strip"><div><b class="num">${items.length}</b><span>${t('Artikel')}</span></div><div><b class="num">${items.filter((i) => i.visible).length}</b><span>${t('im Shop sichtbar')}</span></div><div class="${low ? 'warn' : ''}"><b class="num">${low}</b><span>${t('knapp')}</span></div><div class="${out ? 'bad' : ''}"><b class="num">${out}</b><span>${t('ausverkauft')}</span></div><div><b class="num">${sold}</b><span>${t('verkauft (30 Tage)')}</span></div></div>
    <div class="list">${items.length ? `<div class="row ps-arow head"><div></div><div>${t('Artikel')}</div><div>${t('Varianten · Bestand')}</div><div>${t('Preis')}</div><div>${t('Verkauft')}</div><div>${t('Im Shop')}</div><div></div></div>${rows}` : `<div class="empty"><h3>${t('Noch keine Artikel')}</h3><p>${t('Leg fertige Teile mit Varianten (z. B. Farben), Bestand und Bildern an.')}</p></div>`}</div>
    <p class="meta pt-foot">${t('„Nachdrucken“ legt einen Lager-Auftrag mit der hinterlegten Druckdatei an. Jedes fertige Stück aus einem Lager-Auftrag zählt den Bestand automatisch hoch; jede Bestellung zieht ihn ab (unbezahlte gehen nach Ablauf der Reservierung zurück). Unter dem Meldebestand erscheint der Artikel auf „Heute“.')}</p>`;
}

function psRestockDialog(it, variantId = null) {
  const vs = it.variants;
  const pick = vs.find((v) => v.id === Number(variantId)) || vs.find((v) => v.stock <= v.min_stock && v.file) || vs.find((v) => v.file) || vs[0];
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Nachdrucken: {n}', { n: esc(it.name) })}</h2>
    <label>${t('Variante')}<select name="variant">${vs.map((v) => `<option value="${v.id}" ${v.id === pick.id ? 'selected' : ''} ${v.file && !v.fileMissing ? '' : 'disabled'}>${esc(v.name)} · ${t('{n} auf Lager', { n: v.stock })}${v.file && !v.fileMissing ? '' : ` – ${t('keine Druckdatei')}`}</option>`).join('')}</select></label>
    <div class="two"><label>${t('Stückzahl')}<input name="qty" type="number" min="1" max="9999" value="${Math.max(1, (pick.min_stock || 2) * 3 - Math.max(0, pick.stock))}"></label>
    <label>${t('Stück je Platte')}<input name="perPlate" type="number" min="1" max="500" value="1"></label></div>
    <p class="meta" data-ps-rfile>${esc(pick.fileName || '')}</p>
    <label class="check"><input type="checkbox" name="plan" checked> ${t('gleich in die Warteschlange stellen')}</label>
    <p class="meta">${t('Der Lager-Auftrag erscheint unter Aufträge und in der Warteschlange wie jeder andere. Jedes fertige Stück erhöht den Bestand im Shop.')}</p>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Lager-Auftrag anlegen')}</button></div></form>`);
  if (!vs.some((v) => v.file && !v.fileMissing)) formError(d, t('Für keine Variante ist eine Druckdatei hinterlegt. Unter „Bearbeiten“ → Varianten eine Datei aus PrintDock wählen.'));
  $('[name=variant]', d).addEventListener('change', (e) => { const v = vs.find((x) => x.id === Number(e.target.value)); $('[data-ps-rfile]', d).textContent = v?.fileName || ''; });
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('portal/shop/restock', { method: 'POST', body: { variantId: Number(e.target.variant.value), qty: Number(e.target.qty.value), perPlate: Number(e.target.perPlate.value), plan: e.target.plan.checked } });
      toast(r.message);
      d.close();
      reload('orders', 'production');
      await psLoad(true);
      render();
    } catch (err) { formError(d, err.message); }
  });
}

// ---------------------------------------------------------------- Artikel bearbeiten

const PS_NEW = () => ({ id: 0, name: '', nr: '', category: '', short: '', description: '', specs: '', price: '', weight_g: '', max_qty: 10, visible: true, show_soldout: true, generator_id: '', images: [], image_urls: [], variants: [{ id: 0, name: 'Standard', color: '', stock: 0, min_stock: 2, file: '' }] });

function psOpenEdit(id) {
  const it = id === 'new' ? PS_NEW() : (S.psData?.items || []).find((x) => x.id === Number(id));
  if (!it) return;
  S.psEdit = id === 'new' ? 'new' : it.id;
  S.psDraft = JSON.parse(JSON.stringify(it));
  S.psDraft.dirty = false;
  if (!S.pGen) ptEnsure('gen', async () => { S.pGen = await api('portal/generator'); });
  render();
  window.scrollTo(0, 0);
}

function psTierFor(weight, n = 1) {
  const tiers = S.psData?.settings?.shop_versand || [];
  const pack = Number(S.psData?.settings?.shop_pack_g) || 0;
  const w = weight * n + pack;
  return tiers.find((x) => w <= x.max_g) || null;
}

function vPArtikelEdit() {
  const P = S.psDraft;
  const isNew = !P.id;
  const cats = S.psData?.categories || [];
  const gens = S.pGen?.teile || [];
  const fileOpts = (cur) => {
    const opt = (x) => `<option value="${esc(x.ref)}" ${x.ref === cur ? 'selected' : ''}>${esc(x.name)}</option>`;
    const known = [...(S.psData?.parts || []), ...(S.psData?.files || [])].some((x) => x.ref === cur);
    return `<option value="">– ${t('keine')} –</option>${cur && !known ? `<option value="${esc(cur)}" selected>${t('(gelöscht)')}</option>` : ''}${S.psData?.parts?.length ? `<optgroup label="${esc(t('Teile'))}">${S.psData.parts.map(opt).join('')}</optgroup>` : ''}<optgroup label="${esc(t('Dateien'))}">${(S.psData?.files || []).map(opt).join('')}</optgroup>`;
  };
  const w = psParse(P.weight_g);
  const tier = w ? psTierFor(w) : null;
  let fits = 0;
  if (tier) while (fits < 999 && psTierFor(w, fits + 1) === tier) fits += 1;
  const vrows = P.variants.map((v, i) => `<div class="ps-vrow">
      <input type="color" value="${esc(v.color || '#888888')}" data-psv="${i}:color" aria-label="${esc(t('Farbe'))}" title="${esc(t('Farbe'))}">
      <input class="in" value="${esc(v.name)}" data-psv="${i}:name" aria-label="${esc(t('Variante'))}">
      <span class="ps-stock">${v.id ? `<button type="button" class="x" data-ps-stk="${i}:-1" aria-label="${esc(t('Weniger'))}">−</button><b class="${psStockCls(v)}">${v.stock}</b><button type="button" class="x" data-ps-stk="${i}:1" aria-label="${esc(t('Mehr'))}">+</button>` : `<input class="in num" type="number" min="0" value="${v.stock}" data-psv="${i}:stock" aria-label="${esc(t('Bestand'))}">`}</span>
      <input class="in num" type="number" min="0" value="${v.min_stock}" data-psv="${i}:min_stock" aria-label="${esc(t('Melden ab'))}" title="${esc(t('Melden ab'))}">
      <select class="in" data-psv="${i}:file" aria-label="${esc(t('Druckdatei'))}">${fileOpts(v.file || '')}</select>
      <span class="ps-vacts">${v.id && v.file && !P.dirty ? `<button type="button" class="b b-sm" data-ps-restock="${P.id}" data-ps-rv="${v.id}">${t('Nachdrucken …')}</button>` : ''}${P.variants.length > 1 ? `<button type="button" class="x del" data-ps-vdel="${i}" aria-label="${esc(t('Variante löschen'))}" title="${esc(t('Variante löschen'))}">${ICON.trash}</button>` : ''}</span>
      ${v.lager?.length ? `<span class="meta ps-vlager">⟳ ${v.lager.map((l) => t('{nr}: {d} von {q} fertig', { nr: esc(l.nr || ''), d: l.done, q: l.qty })).join(' · ')}</span>` : ''}
      ${v.watchers ? `<span class="meta ps-vlager">🔔 ${t('{n} warten auf „wieder da“', { n: v.watchers })}</span>` : ''}
    </div>`).join('');
  const cost = P.variants.find((v) => v.cost?.known)?.cost;
  const price = psParse(P.price);
  const imgs = (P.image_urls || []).map((u, i) => `<span class="ps-img ${i ? '' : 'first'}"><img src="${esc(u)}" alt="">${i ? `<button type="button" class="x" data-ps-imgfirst="${i}" title="${esc(t('Als Titelbild'))}">★</button>` : `<em>${t('Titelbild')}</em>`}<button type="button" class="x del" data-ps-imgdel="${i}" aria-label="${esc(t('Bild entfernen'))}">✕</button></span>`).join('');
  return `<div class="bar-row pt-head"><button class="b b-sm" data-ps-act="back">← ${t('Shop-Artikel')}</button><h2>${isNew ? t('Neuer Artikel') : esc(P.name)}</h2>${!isNew && S.psData?.page ? `<a class="b b-sm" href="${esc(S.psData.page)}?a=${encodeURIComponent(P.slug || '')}" target="_blank" rel="noopener">${t('Im Shop ansehen')} ↗</a>` : ''}</div>
    <div class="ps-edit">
      <div class="ps-col">
        <section class="sbox ps-sec"><h3>${t('Artikel')}</h3>
          <div class="ps-grid2"><label>${t('Name')}<input class="in" data-psf="name" value="${esc(P.name)}" maxlength="120"></label><label>${t('Artikelnummer')}<input class="in" data-psf="nr" value="${esc(P.nr || '')}" maxlength="40"></label></div>
          <div class="ps-grid3"><label>${t('Kategorie')}<input class="in" data-psf="category" value="${esc(P.category || '')}" list="psCats" maxlength="60"><datalist id="psCats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
            <label>${t('Preis')}<span class="pt-unit"><input class="in num" data-psf="price" value="${esc(psNum(P.price))}" inputmode="decimal"><span>€</span></span></label>
            <label>${t('Gewicht je Stück')}<span class="pt-unit"><input class="in num" data-psf="weight_g" value="${esc(psNum(P.weight_g))}" inputmode="decimal"><span>g</span></span></label></div>
          <label>${t('Kurztext (Übersicht)')}<input class="in" data-psf="short" value="${esc(P.short || '')}" maxlength="300"></label>
          <label>${t('Beschreibung')}<textarea class="in" rows="4" data-psf="description">${esc(P.description || '')}</textarea></label>
          <div class="ps-grid2"><label>${t('Technische Daten')}<textarea class="in" rows="3" data-psf="specs" placeholder="${esc(`${t('Material')}: PETG\n${t('Maße')}: 40 × 40 × 9 mm`)}">${esc(P.specs || '')}</textarea><span class="meta">${t('eine Angabe je Zeile, „Name: Wert“')}</span></label>
            <label>${t('Passendes Generator-Teil')}<select class="in" data-psf="generator_id"><option value="">– ${t('keins')} –</option>${gens.map((g) => `<option value="${esc(g.id)}" ${g.id === P.generator_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select><span class="meta">${t('zeigt „Nach Maß bauen →“ auf der Artikelseite')}</span></label></div>
        </section>
        <section class="sbox ps-sec"><div class="ps-sh"><h3>${t('Varianten und Bestand')}</h3><button type="button" class="b b-sm" data-ps-act="vadd">${ICON.plus}${t('Variante')}</button></div>
          <div class="ps-vrow head"><span></span><span>${t('Variante')}</span><span>${t('Bestand')}</span><span>${t('Melden ab')}</span><span>${t('Druckdatei')}</span><span></span></div>
          ${vrows}
          <p class="meta">${t('Bestand ändert sich automatisch: + wenn ein Druck aus einem Lager-Auftrag fertig ist, − bei jeder Bestellung (unbezahlte gehen nach Ablauf der Reservierung zurück). − / + korrigiert sofort von Hand.')}</p>
        </section>
      </div>
      <div class="ps-col">
        <section class="sbox ps-sec"><h3>${t('Im Shop')}</h3>
          <label class="ps-sw">${t('Sichtbar')}<span class="tgl"><input type="checkbox" data-psf="visible" ${P.visible ? 'checked' : ''}><span class="sw"></span></span></label>
          <label class="ps-sw">${t('Ausverkauft trotzdem zeigen')}<span class="tgl"><input type="checkbox" data-psf="show_soldout" ${P.show_soldout ? 'checked' : ''}><span class="sw"></span></span></label>
          <label class="ps-sw">${t('Höchstens je Bestellung')}<input class="in num" type="number" min="1" max="999" data-psf="max_qty" value="${P.max_qty}" style="width:5rem"></label>
          <div class="ps-info"><span class="meta">${t('Versandklasse (aus Gewicht)')}</span><b>${tier ? t('{n} bis {k} Stück', { n: esc(tier.name), k: fits }) : w ? t('zu schwer für die Staffel') : '–'}</b></div>
        </section>
        <section class="sbox ps-sec"><h3>${t('Bilder')}</h3>
          <div class="ps-imgs">${imgs}<label class="ps-img add">${ICON.plus}<span>${t('Bild')}</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-ps-imgup></label></div>
          ${P.variants.some((v) => v.file) ? `<button type="button" class="b b-sm" data-ps-act="photo">📷 ${t('Foto vom letzten Druck übernehmen')}</button>` : ''}
          <p class="meta">${t('JPG, PNG oder WebP; das Portal verkleinert auf 1600 px. Das erste Bild ist das Titelbild.')}</p>
        </section>
        ${isNew ? '' : `<section class="sbox ps-sec"><h3>${t('Verkauf')}</h3>
          <p>${t('{n} verkauft in 30 Tagen', { n: P.sold30 || 0 })}</p>
          ${cost ? `<p class="meta">${t('Kosten je Druck laut PrintDock: {m} Material + {e} Strom/Maschine → Marge {g} (bei 1 Stück je Druck)', { m: money(cost.material), e: money(cost.energy + cost.machine), g: money(price - cost.subtotal) })}</p>` : `<p class="meta">${t('Kosten: Druckdatei hinterlegen, dann rechnet PrintDock Material und Strom aus.')}</p>`}
        </section>`}
      </div>
    </div>
    <div class="ps-savebar"><span class="meta">${P.dirty ? t('Ungespeicherte Änderungen') : isNew ? '' : t('Alles gespeichert')}</span>${isNew ? '' : `<button class="b b-sm b-fault" data-ps-act="delete">${ICON.trash}${t('Löschen')}</button>`}<span style="flex:1"></span><button class="b" data-ps-act="back">${t('Abbrechen')}</button><button class="b b-go" data-ps-act="save">${t('Speichern')}</button></div>`;
}

function psDirty() {
  S.psDraft.dirty = true;
  const bar = $('.ps-savebar .meta');
  if (bar) bar.textContent = t('Ungespeicherte Änderungen');
}

async function psSave() {
  const P = S.psDraft;
  const body = {
    id: P.id || 0, name: P.name, nr: P.nr, category: P.category, short: P.short, description: P.description, specs: P.specs,
    price: psParse(P.price), weight_g: psParse(P.weight_g), max_qty: Number(P.max_qty) || 10, visible: P.visible, show_soldout: P.show_soldout,
    generator_id: P.generator_id || '', images: P.images,
    // Bestand bestehender Varianten nicht mitschicken – er ändert sich laufend durch Bestellungen
    variants: P.variants.map((v) => ({ ...(v.id ? { id: v.id } : { stock: Number(v.stock) || 0 }), name: v.name, color: v.color || '', min_stock: Number(v.min_stock) || 0, file: v.file || '' })),
  };
  const r = await run(() => api('portal/shop/items', { method: 'POST', body }));
  if (!r) return;
  toast(r.message || t('Gespeichert'));
  S.psData = r;
  const it = (r.items || []).find((x) => x.id === r.item?.id);
  if (it) { S.psEdit = it.id; S.psDraft = { ...JSON.parse(JSON.stringify(it)), dirty: false }; }
  reload('portal');
  render();
}

async function psUploadImages(list) {
  for (const f of list) {
    if (f.size > 15 * 1024 * 1024) { toast(t('{n} ist zu groß (höchstens 15 MB).', { n: f.name }), true); continue; }
    const r = await run(() => api('portal/shop/image', { method: 'POST', raw: true, body: f, headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
    if (r?.name) { S.psDraft.images.push(r.name); S.psDraft.image_urls.push(r.url); psDirty(); }
  }
  render();
}

// ================================================================ Versand & Zahlung

const psvVal = (k) => (S.psvDraft[k] !== undefined ? S.psvDraft[k] : S.psData?.settings?.[k]);
const psvDirty = () => Object.keys(S.psvDraft).length > 0;

function vPVersand() {
  const title = t('Versand & Zahlung');
  if (!S.psData) {
    if (S.pBusy.psdErr) return ptErrBox('psd', title);
    ptEnsure('psd', async () => { S.pBusy.psdErr = null; await psLoad(true); });
    return ptLoading(title);
  }
  const tiers = psvVal('shop_versand') || [];
  const trows = tiers.map((x, i) => `<div class="ps-trow">
      <input class="in" value="${esc(x.name)}" data-pst="${i}:name" aria-label="${esc(t('Versandart'))}">
      <span class="pt-unit"><input class="in num" value="${esc(psNum(x.max_g))}" data-pst="${i}:max_g" inputmode="decimal" aria-label="${esc(t('bis Gewicht'))}"><span>g</span></span>
      <input class="in" value="${esc(x.dims || '')}" data-pst="${i}:dims" aria-label="${esc(t('max. Maße'))}" placeholder="35 × 25 × 5">
      <span class="pt-unit"><input class="in num" value="${esc(psNum(x.price))}" data-pst="${i}:price" inputmode="decimal" aria-label="${esc(t('Preis'))}"><span>€</span></span>
      <button type="button" class="x del" data-pst-del="${i}" aria-label="${esc(t('Stufe löschen'))}">✕</button></div>`).join('');
  // Probe-Rechnung mit echten Artikeln
  const items = (S.psData.items || []).filter((x) => x.weight_g > 0);
  const pack = psParse(psvVal('shop_pack_g'));
  const pick = (w) => { const s = [...tiers].sort((a, b) => a.max_g - b.max_g).find((x) => w <= psParse(x.max_g)); return s ? `<b>${esc(s.name)} ${money(psParse(s.price))}</b>` : `<b class="bad">${t('zu schwer')}</b>`; };
  const probe = items.length ? [1, 5, 20].map((n) => { const it = items[0]; const wsum = it.weight_g * n + pack; return `${n} × ${esc(it.name)} (${Math.round(it.weight_g)} g) + ${t('Verpackung')} ${Math.round(pack)} g = ${Math.round(wsum)} g → ${pick(wsum)}`; }).join('<br>') : t('Sobald Artikel mit Gewicht angelegt sind, steht hier eine Probe-Rechnung.');
  const mode = psvVal('paypal_mode') || 'sandbox';
  const P = S.portal || {};
  const secretSet = S.psData.settings?.paypal_secret_set;
  const tg = (k, label, hint = '') => `<div class="lrow"><div class="lt"><b>${label}</b>${hint ? `<span>${hint}</span>` : ''}</div><div class="lc"><label class="tgl"><input type="checkbox" data-psvk="${k}" data-psvt="bool" ${psvVal(k) ? 'checked' : ''}><span class="sw"></span></label></div></div>`;
  const inp = (k, label, hint = '', opts = {}) => `<div class="lrow"><div class="lt"><b>${label}</b>${hint ? `<span>${hint}</span>` : ''}</div><div class="lc">${opts.unit ? '<span class="pt-unit">' : ''}<input class="in ${opts.num ? 'num' : ''}" data-psvk="${k}" ${opts.num ? 'data-psvt="num" inputmode="decimal"' : ''} ${opts.type ? `type="${opts.type}"` : ''} value="${esc(opts.num ? psNum(psvVal(k)) : psvVal(k) ?? '')}" placeholder="${esc(opts.ph || '')}" style="${opts.num ? 'width:6rem' : 'min-width:16rem'}" autocomplete="off">${opts.unit ? `<span>${esc(opts.unit)}</span></span>` : ''}</div></div>`;
  return `${ptHead(title)}
    <div class="pt-savebar ${psvDirty() ? 'on' : ''}"><span>${psvDirty() ? t('Ungespeicherte Änderungen') : t('Alles gespeichert')}</span><button class="b b-sm" data-psv-act="discard" ${psvDirty() ? '' : 'disabled'}>${t('Verwerfen')}</button><button class="b b-sm b-go" data-psv-act="save" ${psvDirty() ? '' : 'disabled'}>${t('Speichern')}</button></div>
    <div class="ps-vgrid">
      <div>
        <h3 class="shead">${t('Versandstaffel')}</h3>
        <div class="sbox ps-pad">
          <p class="meta" style="margin-top:0">${t('Das Portal rechnet das Gewicht aller Artikel plus Verpackung zusammen und nimmt die günstigste Stufe, in die alles passt.')}</p>
          <div class="ps-trow head"><span>${t('Versandart')}</span><span>${t('bis Gewicht')}</span><span>${t('max. Maße (cm)')}</span><span>${t('Preis')}</span><span></span></div>
          ${trows}
          <button type="button" class="b b-sm" data-psv-act="tadd">${ICON.plus}${t('Stufe')}</button>
          <div class="ps-probe"><b>${t('Probe-Rechnung')}</b><span>${probe}</span></div>
        </div>
        <div class="sbox">
          ${inp('shop_pack_g', t('Verpackung'), t('wird zum Gewicht addiert'), { num: true, unit: 'g' })}
          ${inp('shop_free_from', t('Versandkostenfrei ab'), t('Warenwert; 0 = nie'), { num: true, unit: '€' })}
          ${tg('shop_abholung', t('Abholung anbieten (kostenlos)'), t('Termin klärst du per Mail'))}
        </div>
        <h3 class="shead">${t('Shop')}</h3>
        <div class="sbox">
          ${tg('shop_on', t('Shop ist offen'), t('aus = Kunden sehen „gerade geschlossen“'))}
          <div class="lrow"><div class="lt"><b>${t('Einleitung')}</b><span>${t('oben auf der Shop-Seite')}</span></div><div class="lc pt-wide"><textarea class="in" rows="2" data-psvk="shop_intro_de" style="width:100%">${esc(psvVal('shop_intro_de') || '')}</textarea></div></div>
          <div class="lrow"><div class="lt"><b>${t('Bei neuen Bestellungen benachrichtigen')}</b><span>${t('Ereignis „Neue Bestellung im Shop“ unter Einstellungen → Benachrichtigungen')}</span></div><div class="lc"><label class="tgl"><input type="checkbox" data-ptp="notifyShop" ${P.notifyShop !== false ? 'checked' : ''}><span class="sw"></span></label></div></div>
        </div>
      </div>
      <div>
        <h3 class="shead">PayPal ${S.psData.paypal_ready ? `<span class="pill pt-st ok">${mode === 'live' ? t('verbunden · Live') : t('verbunden · Sandbox')}</span>` : ''}</h3>
        <div class="sbox">
          ${tg('shop_paypal', t('PayPal anbieten'), t('Kunden zahlen mit PayPal, Karte oder Lastschrift. Bezahlt setzt sich von selbst.'))}
          ${inp('paypal_client', t('Client-ID'), t('developer.paypal.com → Apps & Credentials'), { ph: 'AX…' })}
          <div class="lrow"><div class="lt"><b>${t('Secret')}</b><span>${secretSet ? t('gespeichert – leer lassen, um es zu behalten') : t('noch nicht gespeichert')}</span></div><div class="lc"><input class="in" type="password" data-psvk="paypal_secret" value="${esc(S.psvDraft.paypal_secret || '')}" placeholder="${secretSet ? '••••••••' : ''}" autocomplete="new-password" style="min-width:16rem"></div></div>
          <div class="lrow"><div class="lt"><b>${t('Modus')}</b><span>${t('Sandbox = Testgeld zum Ausprobieren')}</span></div><div class="lc"><div class="seg">${['sandbox', 'live'].map((m) => `<button type="button" aria-pressed="${mode === m}" data-psv-mode="${m}">${m === 'live' ? 'Live' : t('Sandbox (Testgeld)')}</button>`).join('')}</div></div></div>
          <div class="lrow"><div class="lt"><b>${t('Verbindung testen')}</b><span>${t('erst speichern, dann testen')}</span></div><div class="lc"><button type="button" class="b b-sm" data-psv-act="pptest" ${psvDirty() ? 'disabled' : ''}>${t('Testen')}</button></div></div>
          ${inp('shop_reserve_min', t('Ware reservieren während der Zahlung'), t('bricht der Kunde ab, geht sie zurück ins Lager'), { num: true, unit: 'min' })}
        </div>
        <h3 class="shead">${t('Überweisung (Vorkasse)')}</h3>
        <div class="sbox">
          ${tg('shop_ueberweisung', t('Überweisung anbieten'))}
          <div class="lrow"><div class="lt"><b>${t('Bankverbindung')}</b><span>${t('steht in der Bestellmail und auf der Bestellseite')}</span></div><div class="lc pt-wide"><textarea class="in" rows="3" data-psvk="shop_bank" style="width:100%" placeholder="${esc(`${t('Kontoinhaber')}\nIBAN\nBank`)}">${esc(psvVal('shop_bank') || '')}</textarea></div></div>
          ${inp('shop_transfer_days', t('Ware reservieren bei Überweisung'), t('ohne Zahlung geht sie danach zurück ins Lager'), { num: true, unit: t('Tage') })}
          <p class="meta ps-pad">${t('Den Zahlungseingang markierst du unter Shop-Bestellungen als „bezahlt“.')}</p>
        </div>
      </div>
    </div>`;
}

async function psvSave() {
  const body = { ...S.psvDraft };
  if (body.shop_versand) body.shop_versand = body.shop_versand.map((x) => ({ name: x.name, max_g: psParse(x.max_g), dims: x.dims || '', price: psParse(x.price) }));
  for (const k of ['shop_pack_g', 'shop_free_from', 'shop_reserve_min', 'shop_transfer_days']) if (body[k] !== undefined) body[k] = psParse(body[k]);
  if (body.paypal_secret === '') delete body.paypal_secret;
  const r = await run(() => api('portal/shop/settings', { method: 'PUT', body }), t('Gespeichert'));
  if (r) { S.psData = r; S.psvDraft = {}; render(); }
}

// ================================================================ Ereignisse

document.addEventListener('click', async (e) => {
  const el = e.target;
  const fl = el.closest('[data-ps-filter]');
  if (fl) { S.psFilter = fl.dataset.psFilter; return render(); }
  const ship = el.closest('[data-ps-ship]');
  if (ship) {
    e.stopPropagation();
    const o = (S.psOrders?.orders || []).find((x) => x.id === Number(ship.dataset.psShip));
    if (o) { el.closest('dialog')?.close(); psShipDialog(o); }
    return;
  }
  const st = el.closest('[data-ps-st]');
  if (st) {
    e.stopPropagation();
    const [id, status] = st.dataset.psSt.split(':');
    const o = (S.psOrders?.orders || []).find((x) => x.id === Number(id));
    if (status === 'storniert' && !(await confirmBox(t('{nr} stornieren?', { nr: o?.number || '' }), t('Die Ware geht zurück ins Lager, der Kunde bekommt eine Mail. Eine PayPal-Zahlung erstattest du bitte direkt bei PayPal.'), t('Stornieren'), 'b-fault'))) return;
    el.closest('dialog')?.close();
    await run(() => psSetStatus(id, status));
    return;
  }
  const op = el.closest('[data-ps-open]');
  if (op) {
    const o = (S.psOrders?.orders || []).find((x) => x.id === Number(op.dataset.psOpen));
    if (!o) return;
    if (o.unseen) { o.unseen = false; api(`portal/shop/orders/${o.id}/seen`, { method: 'POST' }).then(() => reload('portal')).catch(() => {}); render(); }
    return psOrderDialog(o);
  }
  const ed = el.closest('[data-ps-edit]');
  if (ed) return psOpenEdit(ed.dataset.psEdit);
  const rs = el.closest('[data-ps-restock]');
  if (rs) {
    const it = (S.psData?.items || []).find((x) => x.id === Number(rs.dataset.psRestock));
    if (it) psRestockDialog(it, rs.dataset.psRv);
    return;
  }
  const vd = el.closest('[data-ps-vdel]');
  if (vd) { S.psDraft.variants.splice(Number(vd.dataset.psVdel), 1); S.psDraft.dirty = true; return render(); }
  const sk = el.closest('[data-ps-stk]');
  if (sk) {
    const [i, d] = sk.dataset.psStk.split(':').map(Number);
    const v = S.psDraft.variants[i];
    const r = await run(() => api('portal/shop/stock', { method: 'POST', body: { variantId: v.id, delta: d } }));
    if (r) {
      v.stock = r.stock;
      const it = (S.psData?.items || []).find((x) => x.id === S.psDraft.id);
      const sv = it?.variants.find((x) => x.id === v.id);
      if (sv) sv.stock = r.stock;
      render();
    }
    return;
  }
  const imf = el.closest('[data-ps-imgfirst]');
  if (imf) {
    const i = Number(imf.dataset.psImgfirst);
    for (const k of ['images', 'image_urls']) S.psDraft[k].unshift(S.psDraft[k].splice(i, 1)[0]);
    psDirty();
    return render();
  }
  const imd = el.closest('[data-ps-imgdel]');
  if (imd) {
    const i = Number(imd.dataset.psImgdel);
    for (const k of ['images', 'image_urls']) S.psDraft[k].splice(i, 1);
    psDirty();
    return render();
  }
  const pm = el.closest('[data-psv-mode]');
  if (pm) { S.psvDraft.paypal_mode = pm.dataset.psvMode; return render(); }
  const td = el.closest('[data-pst-del]');
  if (td) { const list = [...(psvVal('shop_versand') || [])]; list.splice(Number(td.dataset.pstDel), 1); S.psvDraft.shop_versand = list; return render(); }
  const va = el.closest('[data-psv-act]');
  if (va) {
    const a = va.dataset.psvAct;
    if (a === 'discard') { S.psvDraft = {}; return render(); }
    if (a === 'save') return psvSave();
    if (a === 'tadd') { S.psvDraft.shop_versand = [...(psvVal('shop_versand') || []).map((x) => ({ ...x })), { name: '', max_g: '', dims: '', price: '' }]; return render(); }
    if (a === 'pptest') { const r = await run(() => api('portal/shop/paypal-test', { method: 'POST' })); if (r) toast(r.message); return; }
  }
  const act = el.closest('[data-ps-act]');
  if (!act) {
    const rt = el.closest('[data-pt-retry="pso"],[data-pt-retry="psd"]');
    if (rt) { S.pBusy[`${rt.dataset.ptRetry}Err`] = null; render(); }
    return;
  }
  const a = act.dataset.psAct;
  if (a === 'reloadOrders') { S.psOrders = await run(() => api('portal/shop/orders')) || S.psOrders; return render(); }
  if (a === 'seenAll') { await run(() => api('portal/shop/seen', { method: 'POST' })); for (const o of S.psOrders?.orders || []) o.unseen = false; reload('portal'); return render(); }
  if (a === 'packlist') return psPacklist();
  if (a === 'back') {
    if (S.psDraft?.dirty && !(await confirmBox(t('Änderungen verwerfen?'), t('Der Artikel ist noch nicht gespeichert.'), t('Verwerfen'), 'b-fault'))) return;
    S.psEdit = null; S.psDraft = null; return render();
  }
  if (a === 'save') return psSave();
  if (a === 'vadd') { S.psDraft.variants.push({ id: 0, name: '', color: '#888888', stock: 0, min_stock: 2, file: S.psDraft.variants[0]?.file || '' }); S.psDraft.dirty = true; return render(); }
  if (a === 'delete') {
    if (!(await confirmBox(t('„{n}“ löschen?', { n: S.psDraft.name }), t('Der Artikel verschwindet aus dem Shop. Bestellungen behalten Name und Preis.'), t('Löschen'), 'b-fault'))) return;
    const r = await run(() => api(`portal/shop/items/${S.psDraft.id}`, { method: 'DELETE' }));
    if (r) { S.psData = r; S.psEdit = null; S.psDraft = null; toast(r.message); render(); }
    return;
  }
  if (a === 'photo') {
    const refs = S.psDraft.variants.map((v) => v.file).filter(Boolean);
    const r = await run(() => api('portal/shop/photo', { method: 'POST', body: { refs } }));
    if (r?.name) { S.psDraft.images.push(r.name); S.psDraft.image_urls.push(r.url); psDirty(); toast(t('Foto übernommen')); render(); }
  }
});

document.addEventListener('input', (e) => {
  const f = e.target.closest('[data-psf]');
  if (f && S.psDraft) {
    S.psDraft[f.dataset.psf] = f.type === 'checkbox' ? f.checked : f.value;
    psDirty();
    return;
  }
  const v = e.target.closest('[data-psv]');
  if (v && S.psDraft) {
    const [i, k] = v.dataset.psv.split(':');
    S.psDraft.variants[Number(i)][k] = v.value;
    psDirty();
    return;
  }
  const s = e.target.closest('[data-psvk]');
  if (s && s.type !== 'checkbox') {
    S.psvDraft[s.dataset.psvk] = s.value;
    psvBar();
    return;
  }
  const tr = e.target.closest('[data-pst]');
  if (tr) {
    const [i, k] = tr.dataset.pst.split(':');
    const list = (psvVal('shop_versand') || []).map((x) => ({ ...x }));
    list[Number(i)][k] = tr.value;
    S.psvDraft.shop_versand = list;
    psvBar();
  }
});
function psvBar() {
  const bar = $('.pt-savebar');
  if (!bar) return;
  bar.classList.add('on');
  bar.firstElementChild.textContent = t('Ungespeicherte Änderungen');
  bar.querySelectorAll('button').forEach((b) => { b.disabled = false; });
}

document.addEventListener('change', async (e) => {
  const el = e.target;
  // Auswahlfelder und Schalter im Artikel neu zeichnen (Versandklasse, Nachdrucken-Knöpfe)
  if (el.matches('[data-psf="weight_g"],[data-psf="visible"],[data-psf="show_soldout"],[data-psv$=":file"],[data-psf="generator_id"]') && S.psDraft) return render();
  const sk = el.closest('[data-psvk][data-psvt="bool"]');
  if (sk) { S.psvDraft[sk.dataset.psvk] = sk.checked; return render(); }
  const up = el.closest('[data-ps-imgup]');
  if (up?.files?.length) { const fl = [...up.files]; up.value = ''; return psUploadImages(fl); }
  const vis = el.closest('[data-ps-vis]');
  if (vis) {
    const it = (S.psData?.items || []).find((x) => x.id === Number(vis.dataset.psVis));
    if (!it) return;
    const r = await run(() => api('portal/shop/items', { method: 'POST', body: { id: it.id, name: it.name, nr: it.nr, category: it.category, short: it.short, description: it.description, specs: it.specs, price: it.price, weight_g: it.weight_g, max_qty: it.max_qty, visible: vis.checked, show_soldout: it.show_soldout, generator_id: it.generator_id || '', images: it.images, variants: it.variants.map((v) => ({ id: v.id, name: v.name, color: v.color || '', min_stock: v.min_stock, file: v.file || '' })) } }), vis.checked ? t('Im Shop sichtbar') : t('Im Shop ausgeblendet'));
    if (r) S.psData = r;
    return render();
  }
  const on = el.closest('[data-ps-shopon]');
  if (on) {
    const r = await run(() => api('portal/shop/settings', { method: 'PUT', body: { shop_on: on.checked } }), on.checked ? t('Shop ist jetzt offen') : t('Shop ist geschlossen'));
    if (r) S.psData = r;
    return render();
  }
});

/** Live: neue Shop-Bestellungen → Einblendung, Listen neu laden */
function onPortalShop(list) {
  for (const o of (list || []).slice(0, 3)) toast(`🛒 ${o.status === 'bezahlt' ? t('Shop-Bestellung bezahlt') : t('Neue Shop-Bestellung (Überweisung)')}: ${o.number}${o.name ? ` · ${o.name}` : ''} · ${money(o.total)}`);
  S.psOrders = null;
  reload('portal');
}

/** „Heute“: Bestellungen zum Versenden und knapper Bestand */
{
  const base = typeof portalTodoHTML === 'function' ? portalTodoHTML : () => '';
  portalTodoHTML = function () {
    let out = base();
    if (!psOn() || psArticles() || S.app?.me?.role === 'operator') return out;
    const c = S.portal?.shop || {};
    if (c.versenden) out += todo('warn td-wide', '📦', c.versenden === 1 ? t('1 Shop-Bestellung zu versenden') : t('{n} Shop-Bestellungen zu versenden', { n: c.versenden }), (c.neu || []).filter((x) => x.status === 'bezahlt').map((x) => esc(`${x.number} · ${x.name}`)).slice(0, 3).join(' · '), `<button class="b b-sm b-go" data-view="pshop">${t('Ansehen')}</button>`);
    const low = c.low || [];
    if (low.length) out += todo('info td-wide', '🛒', low.length === 1 ? t('Bestand knapp: {n}', { n: esc(`${low[0].name}${low[0].variant !== 'Standard' ? ` ${low[0].variant}` : ''}`) }) : t('{n} Shop-Artikel werden knapp', { n: low.length }), low.slice(0, 4).map((x) => esc(`${x.name}${x.variant !== 'Standard' ? ` ${x.variant}` : ''} (${x.stock})`)).join(' · '), `<button class="b b-sm" data-view="partikel">${t('Nachdrucken')}</button>`);
    return out;
  };
}

Object.assign(VIEW_FN, { pshop: vPShop, partikel: vPArtikel, pversand: vPVersand });

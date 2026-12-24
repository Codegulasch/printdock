/* PrintDock – Geschäft → Artikel: eine Artikelliste für alle Kanäle.
   Ein Artikel hat Varianten; je Variante steht fest, was gedruckt wird (Teile, Dateien, Modelle, Sets) und wie viele
   fertig im Lager liegen. Im Portal-Shop wird der Artikel veröffentlicht, Etsy-Angebote werden einer Variante zugeordnet. */

Object.assign(S, { ar: null, arEdit: null, arDraft: null, arLinkAfter: null });

const arMoney = (v) => Number(v || 0).toLocaleString(LOC, { style: 'currency', currency: 'EUR' });
const arNum = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
const arParse = (v) => Number(String(v ?? '').replace(/\s|€|g/g, '').replace(',', '.')) || 0;
const arStockCls = (v) => (v.stock <= 0 ? 'aus' : v.stock <= (v.min || 0) ? 'knapp' : 'da');
const arPartsText = (v) => (v.parts || []).map((p) => `${p.qty > 1 ? `${p.qty} × ` : ''}${p.target?.name || t('gelöscht')}`).join(' + ');

async function arLoad() {
  S.ar = await api('sales/items');
  return S.ar;
}

// Liste neu laden, wenn sich im Verkauf etwas ändert (Lager, Bestellungen)
{
  const base = loaders.sales;
  if (base) loaders.sales = async () => { await base(); if (S.ar && S.view === 'articles' && !S.arDraft) await arLoad().catch(() => {}); };
}

function arEnsureLists() {
  if (!S.files || !S.parts) loaders.files?.().then(render).catch(() => {});
  if (on('scad') && !S.scadList) api('scad').then((r) => { S.scadList = r; }).catch(() => {});
  if (!S.boxes) api('sales/boxes').then((r) => { S.boxes = r; }).catch(() => {});
}

function vArticles() {
  arEnsureLists();
  if (S.arEdit) return vArticleEdit();
  const title = t('Artikel');
  if (!S.ar) {
    arLoad().then(render).catch((err) => toast(err.message, true));
    return `<div class="page-head"><h1>${title}</h1></div><div class="empty">${t('Lade …')}</div>`;
  }
  const A = S.ar;
  const shop = A.shop || {};
  const open = (A.channels || []).filter((c) => !c.link && !c.legacy);
  const linksOf = (a) => (A.channels || []).filter((c) => c.link?.articleId === a.id);
  const rows = A.articles.map((a) => {
    const chips = a.variants.map((v) => `<span class="ps-chip ${arStockCls(v)}" title="${esc(arPartsText(v) || t('noch nicht festgelegt, was gedruckt wird'))}${v.min ? ` · ${esc(t('Meldebestand {n}', { n: v.min }))}` : ''}${v.incoming ? ` · ${esc(t('{n} im Druck', { n: v.incoming }))}` : ''}">${v.color ? `<i style="background:${esc(v.color)}"></i>` : ''}${esc(v.name)} ${v.stock}${v.incoming ? ' ⟳' : ''}${v.mapped ? '' : ' ⚠'}</span>`).join('');
    const links = linksOf(a);
    const ch = [
      a.shop.on ? `<span class="pill ${a.shop.error ? 'warn' : 'ok'}" title="${esc(a.shop.error || (a.shop.syncedAt ? t('übertragen {d}', { d: tfmt(a.shop.syncedAt) }) : t('noch nicht übertragen')))}">${t('Shop')}${a.shop.error ? ' ⚠' : ''}</span>` : '',
      ...[...new Set(links.map((l) => l.channel))].map((c) => `<span class="pill">${esc(slCh(c)?.label || c)} ${links.filter((l) => l.channel === c).length}</span>`),
    ].filter(Boolean).join(' ');
    return `<div class="row ar-row" data-ar-edit="${esc(a.id)}">
      <div class="ps-thumb">${a.images[0] ? `<img src="${esc(a.images[0].url)}" alt="" loading="lazy">` : `<i style="background:${esc(a.variants[0]?.color || 'var(--panel2)')}"></i>`}</div>
      <div class="c-main"><b>${esc(a.name)}</b><div class="meta">${esc([a.nr, a.category].filter(Boolean).join(' · '))}</div></div>
      <div><span class="lbl">${t('Varianten · Lager')}</span><div class="ps-chips">${chips}</div></div>
      <div><span class="lbl">${t('Preis')}</span><b>${a.price ? arMoney(a.price) : '–'}</b></div>
      <div><span class="lbl">${t('Verkauft über')}</span>${ch || `<span class="meta">${t('noch nirgends')}</span>`}</div>
      <div class="acts"><button class="b b-sm" data-ar-restock="${esc(a.id)}">${t('Nachdrucken')}</button></div>
    </div>`;
  }).join('');
  const openRows = open.map((c, i) => `<div class="row ar-orow">
      <div class="c-main"><b>${esc(c.title)}</b>${c.variant ? `<div class="meta">${esc(c.variant)}</div>` : ''}<div class="meta">${esc(slCh(c.channel)?.label || c.channel)}${c.sku ? ` · SKU ${esc(c.sku)}` : ''}${c.open ? ` · <b>${t('{n} offen', { n: c.open })}</b>` : ''}</div></div>
      <div class="acts"><button class="b b-sm" data-ar-new-from="${i}">${t('Neuer Artikel daraus')}</button><button class="b b-sm b-go" data-ar-link="${i}">${t('Verknüpfen')}</button></div></div>`).join('');
  const legacy = (A.channels || []).filter((c) => c.legacy && !c.link);
  const shopNote = !shop.on ? '' : !shop.ready
    ? `<p class="pt-warn">${shop.supported === false ? t('Das Druckportal hat keinen Shop.') : t('Der Portal-Shop braucht Druckportal 1.8 (verbunden: {v}). Nach dem Update übernimmt PrintDock die Shop-Artikel einmal und pflegt sie ab dann hier.', { v: esc(shop.version || '?') })}</p>`
    : '';
  const head = `<div class="page-head"><h1>${title}</h1><div class="vh-act">${shop.ready ? `<button class="b b-sm" data-ar-act="sync" title="${esc(t('Alle Shop-Artikel und den Bestand ans Druckportal übertragen'))}">${t('Mit Shop abgleichen')}</button>` : ''}<button class="b b-sm b-go" data-ar-act="new">${ICON.plus}${t('Neuer Artikel')}</button></div></div>`;
  return `${head}
    <p class="meta" style="margin-top:0">${t('Alles, was du verkaufst – einmal angelegt, für alle Kanäle. Je Variante steht fest, was gedruckt wird und wie viele fertig im Lager liegen. Im Portal-Shop wird der Artikel mit Bildern und Bestand veröffentlicht; Etsy-Angebote verknüpfst du mit einer Variante.')}</p>
    ${shopNote}
    ${open.length ? `<h3 class="sec-h">${t('Noch nicht verknüpft')} <span class="badge">${open.length}</span></h3><p class="meta">${t('Diese Angebote kamen mit Bestellungen herein. Verknüpfe jedes einmal mit einer Artikel-Variante – danach legt PrintDock Aufträge selbst an und meldet auf Wunsch den Bestand.')}</p><div class="list">${openRows}</div>` : ''}
    ${legacy.length ? `<p class="meta">${t('{n} Angebote nutzen noch eine alte Teile-Zuordnung – sie funktionieren weiter; „Verknüpfen“ stellt sie auf einen Artikel um.', { n: legacy.length })}</p>` : ''}
    <div class="list">${A.articles.length ? `<div class="row ar-row head"><div></div><div>${t('Artikel')}</div><div>${t('Varianten · Lager')}</div><div>${t('Preis')}</div><div>${t('Verkauft über')}</div><div></div></div>${rows}` : `<div class="empty"><h3>${t('Noch keine Artikel')}</h3><p>${t('Leg an, was du verkaufst: Name, Preis, Varianten (z. B. Farben) und was dafür gedruckt wird.')}</p></div>`}</div>
    <p class="meta pt-foot">${t('Lager: „Nachdrucken“ legt einen Lager-Auftrag an, jedes fertige Stück zählt den Bestand hoch. Jede Bestellung aus dem Lager zieht ihn ab. Der Portal-Shop bekommt den Bestand automatisch.')}</p>`;
}

// ---------------------------------------------------------------- Verknüpfen (Etsy & Co.)

function arLinkDialog(c) {
  const opts = (S.ar?.options || []).map((o) => `<option value="${esc(o.key)}" ${c.link?.key === o.key ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
  const ch = slCh(c.channel);
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Angebot verknüpfen')}</h2>
    <p><b>${esc(c.title)}</b>${c.variant ? `<br><span class="meta">${esc(c.variant)}</span>` : ''}<br><span class="meta">${esc(ch?.label || c.channel)}${c.sku ? ` · SKU ${esc(c.sku)}` : ''}</span></p>
    <label>${t('Artikel-Variante')}<select name="article" required><option value="">${t('– wählen –')}</option>${opts}</select></label>
    ${ch?.stockSync ? `<fieldset><legend>${t('Bestand an {ch} melden', { ch: esc(ch.label) })}</legend>
      <label class="check"><input type="radio" name="stockMode" value="off" ${c.stockMode === 'off' ? 'checked' : ''}> ${t('Nicht melden (Menge bei Etsy selbst pflegen)')}</label>
      <label class="check"><input type="radio" name="stockMode" value="stock" ${c.stockMode === 'stock' ? 'checked' : ''}> ${t('Lagerbestand melden (so viele, wie fertig im Lager liegen)')}</label>
      <label class="check"><input type="radio" name="stockMode" value="fixed" ${c.stockMode === 'fixed' ? 'checked' : ''}> ${t('Auf Bestellung drucken: immer diese Menge melden')} <input class="in" name="fixedQty" type="number" min="1" max="999" value="${c.fixedQty || 10}" style="width:5rem"></label></fieldset>` : ''}
    <p class="form-error" hidden></p>
    <div class="dlg-actions">${c.link ? `<button type="button" class="b b-fault" data-ar-unlink>${t('Verknüpfung lösen')}</button>` : ''}<span style="flex:1"></span><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`);
  const save = async (article) => {
    const f = $('form', d);
    const r = await api('sales/links', { method: 'PUT', body: { channel: c.channel, key: c.key, title: c.title, variant: c.variant, listingId: c.listingId, article, ...(f.stockMode ? { stockMode: f.stockMode.value, fixedQty: Number(f.fixedQty.value) } : {}) } });
    toast(r.created === 1 ? t('Gespeichert – Auftrag angelegt') : r.created ? t('Gespeichert – {n} Aufträge angelegt', { n: r.created }) : t('Gespeichert'));
    d.close();
    await arLoad();
    reload('sales', 'orders');
    render();
  };
  d.addEventListener('click', async (e) => { if (e.target.closest('[data-ar-unlink]')) { try { await save(''); } catch (err) { formError(d, err.message); } } });
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!e.target.article.value) return formError(d, t('Bitte eine Variante wählen'));
    try { await save(e.target.article.value); } catch (err) { formError(d, err.message); }
  });
}

// ---------------------------------------------------------------- Nachdrucken, Bestand

function arRestockDialog(a, variantId = null) {
  const vs = a.variants;
  const pick = vs.find((v) => v.id === variantId) || vs.find((v) => v.mapped && v.stock <= v.min) || vs.find((v) => v.mapped) || vs[0];
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Nachdrucken: {n}', { n: esc(a.name) })}</h2>
    <label>${t('Variante')}<select name="variant">${vs.map((v) => `<option value="${esc(v.key)}" ${v.id === pick.id ? 'selected' : ''} ${v.mapped ? '' : 'disabled'}>${esc(v.name)} · ${t('{n} auf Lager', { n: v.stock })}${v.mapped ? '' : ` – ${t('nichts zum Drucken hinterlegt')}`}</option>`).join('')}</select></label>
    <label>${t('Stückzahl')}<input name="qty" type="number" min="1" max="9999" value="${Math.max(1, (pick.min || 2) * 3 - Math.max(0, pick.stock))}"></label>
    <label class="check"><input type="checkbox" name="plan" checked> ${t('gleich in die Warteschlange stellen')}</label>
    <p class="meta">${t('Der Lager-Auftrag druckt alle Teile der Variante. Jedes fertige Stück zählt den Bestand hoch – auch im Portal-Shop.')}</p>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Lager-Auftrag anlegen')}</button></div></form>`);
  if (!vs.some((v) => v.mapped)) formError(d, t('Für keine Variante ist hinterlegt, was gedruckt wird. Unter „Bearbeiten“ → Varianten festlegen.'));
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('sales/stock/restock', { method: 'POST', body: { ref: e.target.variant.value, qty: Number(e.target.qty.value), plan: e.target.plan.checked } });
      toast(r.message);
      d.close();
      reload('orders', 'production');
      await arLoad();
      render();
    } catch (err) { formError(d, err.message); }
  });
}

function arStockDialog(v) {
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Lager: {n}', { n: esc(v.label || v.name) })}</h2>
    <div class="two"><label>${t('Bestand (gezählt)')}<input name="set" type="number" min="0" value="${v.stock}"></label>
    <label>${t('Melden ab')}<input name="min" type="number" min="0" value="${v.min || 0}"></label></div>
    <p class="meta">${t('Inventur: trägt den gezählten Bestand ein. Die Änderung steht im Lager-Verlauf.')}</p>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Speichern')}</button></div></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('sales/stock/adjust', { method: 'POST', body: { ref: v.key, set: Number(e.target.set.value), min: Number(e.target.min.value), reason: 'Inventur' } });
      d.close();
      await arLoad();
      if (S.arDraft) { const a = S.ar.articles.find((x) => x.id === S.arDraft.id); const nv = a?.variants.find((x) => x.id === v.id); const dv = S.arDraft.variants.find((x) => x.id === v.id); if (nv && dv) Object.assign(dv, { stock: nv.stock, min: nv.min }); }
      render();
    } catch (err) { formError(d, err.message); }
  });
}

// ---------------------------------------------------------------- Bearbeiten

const AR_NEW = (from = {}) => ({ id: '', name: from.title || '', nr: '', category: '', short: '', description: '', specs: '', price: '', weightG: '', boxId: '', images: [], shop: { on: false, visible: true, showSoldout: true, maxQty: 10, generatorId: '' }, variants: [{ id: '', name: from.variant || 'Standard', color: '', sku: from.sku || '', parts: [], min: 0, stock: 0 }] });

function arOpenEdit(id, from = null) {
  const a = id === 'new' ? AR_NEW(from || {}) : (S.ar?.articles || []).find((x) => x.id === id);
  if (!a) return;
  S.arEdit = id;
  S.arDraft = JSON.parse(JSON.stringify(a));
  S.arDraft.dirty = Boolean(from);
  if (S.ar?.shop?.on && !S.pGen) api('portal/generator').then((r) => { S.pGen = r; }).catch(() => {});
  render();
  window.scrollTo(0, 0);
}

function vArticleEdit() {
  const P = S.arDraft;
  const isNew = !P.id;
  const cats = [...new Set((S.ar?.articles || []).map((a) => a.category).filter(Boolean))];
  const gens = S.pGen?.teile || [];
  const shopReady = S.ar?.shop?.ready;
  const vrows = P.variants.map((v, i) => `<div class="ar-vrow">
      <input type="color" value="${esc(v.color || '#888888')}" data-arv="${i}:color" aria-label="${esc(t('Farbe'))}" title="${esc(t('Farbe'))}">
      <input class="in" value="${esc(v.name)}" data-arv="${i}:name" aria-label="${esc(t('Variante'))}" placeholder="${esc(t('z. B. Rot'))}">
      <input class="in" value="${esc(v.sku || '')}" data-arv="${i}:sku" aria-label="SKU" placeholder="SKU">
      <span class="ar-vparts">${v.parts?.length ? esc(arPartsText(v)) : `<span class="warn">${t('nichts festgelegt')}</span>`} <button type="button" class="lnk" data-ar-parts="${i}">${v.parts?.length ? t('ändern') : t('festlegen')}</button></span>
      <span class="ar-vstock">${v.id ? `<button type="button" class="ps-chip ${arStockCls(v)}" data-ar-stock="${i}" title="${esc(t('Bestand zählen / Meldebestand'))}">${v.stock} ${t('im Lager')}${v.min ? ` · ${t('ab {n} melden', { n: v.min })}` : ''}</button>` : `<span class="meta">${t('nach dem Speichern')}</span>`}</span>
      <span class="ps-vacts">${v.id && v.parts?.length && !P.dirty ? `<button type="button" class="b b-sm" data-ar-restock="${esc(P.id)}" data-ar-rv="${esc(v.id)}">${t('Nachdrucken …')}</button>` : ''}${P.variants.length > 1 ? `<button type="button" class="x del" data-ar-vdel="${i}" aria-label="${esc(t('Variante löschen'))}" title="${esc(t('Variante löschen'))}">${ICON.trash}</button>` : ''}</span>
    </div>`).join('');
  const imgs = P.images.map((im, i) => `<span class="ps-img ${i ? '' : 'first'}"><img src="${esc(im.url)}" alt="">${i ? `<button type="button" class="x" data-ar-imgfirst="${i}" title="${esc(t('Als Titelbild'))}">★</button>` : `<em>${t('Titelbild')}</em>`}<button type="button" class="x del" data-ar-imgdel="${i}" aria-label="${esc(t('Bild entfernen'))}">✕</button></span>`).join('');
  const links = (S.ar?.channels || []).filter((c) => c.link?.articleId === P.id);
  const boxes = S.boxes?.boxes || [];
  return `<div class="bar-row pt-head"><button class="b b-sm" data-ar-act="back">← ${t('Artikel')}</button><h2>${isNew ? t('Neuer Artikel') : esc(P.name)}</h2>${P.shop?.url ? `<a class="b b-sm" href="${esc(P.shop.url)}" target="_blank" rel="noopener">${t('Im Shop ansehen')} ↗</a>` : ''}</div>
    <div class="ps-edit">
      <div class="ps-col">
        <section class="sbox ps-sec"><h3>${t('Artikel')}</h3>
          <div class="ps-grid2"><label>${t('Name')}<input class="in" data-arf="name" value="${esc(P.name)}" maxlength="120"></label><label>${t('Artikelnummer')}<input class="in" data-arf="nr" value="${esc(P.nr || '')}" maxlength="40" placeholder="${esc(t('wird vergeben'))}"></label></div>
          <div class="ps-grid3"><label>${t('Kategorie')}<input class="in" data-arf="category" value="${esc(P.category || '')}" list="arCats" maxlength="60"><datalist id="arCats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
            <label>${t('Preis')}<span class="pt-unit"><input class="in num" data-arf="price" value="${esc(arNum(P.price))}" inputmode="decimal"><span>€</span></span></label>
            <label>${t('Gewicht je Stück')}<span class="pt-unit"><input class="in num" data-arf="weightG" value="${esc(arNum(P.weightG))}" inputmode="decimal" placeholder="${esc(t('aus der Druckdatei'))}"><span>g</span></span></label></div>
          <label>${t('Versandkarton')}<select class="in" data-arf="boxId"><option value="">${t('– keiner –')}</option>${boxes.map((b) => `<option value="${esc(b.id)}" ${P.boxId === b.id ? 'selected' : ''}>${esc(b.name)} (${b.l} × ${b.w} × ${b.h})</option>`).join('')}</select></label>
        </section>
        <section class="sbox ps-sec"><div class="ps-sh"><h3>${t('Varianten, Druck und Lager')}</h3><button type="button" class="b b-sm" data-ar-act="vadd">${ICON.plus}${t('Variante')}</button></div>
          <div class="ar-vrow head"><span></span><span>${t('Variante')}</span><span>SKU</span><span>${t('Was gedruckt wird')}</span><span>${t('Lager')}</span><span></span></div>
          ${vrows}
          <p class="meta">${t('Je Variante legst du fest, was für ein verkauftes Stück gedruckt wird – ein Teil, eine Datei, ein personalisiertes Modell oder ein Set aus mehreren Teilen. Der Bestand zählt fertige Stück dieser Variante.')}</p>
        </section>
        <section class="sbox ps-sec"><h3>${t('Texte (Shop)')}</h3>
          <label>${t('Kurztext (Übersicht)')}<input class="in" data-arf="short" value="${esc(P.short || '')}" maxlength="300"></label>
          <label>${t('Beschreibung')}<textarea class="in" rows="4" data-arf="description">${esc(P.description || '')}</textarea></label>
          <label>${t('Technische Daten')}<textarea class="in" rows="3" data-arf="specs" placeholder="${esc(`${t('Material')}: PETG\n${t('Maße')}: 40 × 40 × 9 mm`)}">${esc(P.specs || '')}</textarea><span class="meta">${t('eine Angabe je Zeile, „Name: Wert“')}</span></label>
        </section>
      </div>
      <div class="ps-col">
        <section class="sbox ps-sec"><h3>${t('Portal-Shop')}</h3>
          ${shopReady || P.shop.on ? `<label class="ps-sw">${t('Im Shop anbieten')}<span class="tgl"><input type="checkbox" data-ars="on" ${P.shop.on ? 'checked' : ''}><span class="sw"></span></span></label>
          ${P.shop.on ? `<label class="ps-sw">${t('Sichtbar')}<span class="tgl"><input type="checkbox" data-ars="visible" ${P.shop.visible ? 'checked' : ''}><span class="sw"></span></span></label>
          <label class="ps-sw">${t('Ausverkauft trotzdem zeigen')}<span class="tgl"><input type="checkbox" data-ars="showSoldout" ${P.shop.showSoldout ? 'checked' : ''}><span class="sw"></span></span></label>
          <label class="ps-sw">${t('Höchstens je Bestellung')}<input class="in num" type="number" min="1" max="999" data-ars="maxQty" value="${P.shop.maxQty}" style="width:5rem"></label>
          ${gens.length ? `<label>${t('Passendes Generator-Teil')}<select class="in" data-ars="generatorId"><option value="">– ${t('keins')} –</option>${gens.map((g) => `<option value="${esc(g.id)}" ${g.id === P.shop.generatorId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}
          ${P.shop.error ? `<p class="pt-warn">${t('Übertragen ging nicht: {e}', { e: esc(P.shop.error) })}</p>` : P.shop.syncedAt ? `<p class="meta">${t('Im Shop seit {d}', { d: tfmt(P.shop.syncedAt) })}</p>` : ''}` : ''}` : `<p class="meta">${t('Mit Druckportal 1.8 und eingeschaltetem Shop kannst du den Artikel hier im Portal-Shop anbieten.')}</p>`}
        </section>
        <section class="sbox ps-sec"><h3>${t('Bilder')}</h3>
          <div class="ps-imgs">${imgs}<label class="ps-img add">${ICON.plus}<span>${t('Bild')}</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-ar-imgup></label></div>
          ${P.variants.some((v) => v.parts?.length) ? `<button type="button" class="b b-sm" data-ar-act="photo">📷 ${t('Foto vom letzten Druck übernehmen')}</button>` : ''}
          <p class="meta">${t('JPG, PNG oder WebP. Das erste Bild ist das Titelbild.')}</p>
        </section>
        ${isNew ? '' : `<section class="sbox ps-sec"><h3>${t('Andere Kanäle')}</h3>
          ${links.length ? links.map((c) => `<p>${esc(slCh(c.channel)?.label || c.channel)}: <b>${esc(c.title)}</b>${c.variant ? ` <span class="meta">(${esc(c.variant)})</span>` : ''} → ${esc(c.link.name)}</p>`).join('') : `<p class="meta">${t('Keine Etsy-Angebote verknüpft. Angebote erscheinen mit der ersten Bestellung unter „Noch nicht verknüpft“.')}</p>`}
        </section>`}
      </div>
    </div>
    <div class="ps-savebar"><span class="meta">${P.dirty ? t('Ungespeicherte Änderungen') : isNew ? '' : t('Alles gespeichert')}</span>${isNew ? '' : `<button class="b b-sm b-fault" data-ar-act="delete">${ICON.trash}${t('Löschen')}</button>`}<span style="flex:1"></span><button class="b" data-ar-act="back">${t('Abbrechen')}</button><button class="b b-go" data-ar-act="save">${t('Speichern')}</button></div>`;
}

function arDirty() {
  S.arDraft.dirty = true;
  const bar = $('.ps-savebar .meta');
  if (bar) bar.textContent = t('Ungespeicherte Änderungen');
}

/** Was je Variante gedruckt wird (wie früher die Artikel-Zuordnung: Teile, Dateien, Modelle, Sets) */
function arPartsDialog(i) {
  const v = S.arDraft.variants[i];
  const rowHtml = (p = {}) => `<div class="sl-mrow"><select class="in" name="ref">${slRefOptions(p.ref || '')}</select>
    <label class="meta">${t('Stück je Artikel')}<input class="in" name="qty" type="number" min="1" max="999" value="${p.qty || 1}"></label>
    <label class="meta">${t('Je Platte')}<input class="in" name="perPlate" type="number" min="1" max="500" value="${p.perPlate || 1}"></label>
    <button type="button" class="x del" data-sl-mdel title="${esc(t('Entfernen'))}">${ICON.trash}</button>
    <div class="sl-mscad" data-sl-mscad="${esc(JSON.stringify({ presetId: p.presetId || '', bind: p.bind || {} }))}" hidden></div></div>`;
  const d = openDialog(`<form class="dlg" method="dialog">
    <h2>${t('Was wird gedruckt?')}</h2>
    <p><b>${esc(S.arDraft.name || t('Neuer Artikel'))}</b> · ${esc(v.name)}</p>
    <p class="meta">${t('Für ein verkauftes Stück dieser Variante. „Je Platte“ = so viele Stück passen in einen Druck. Bei Sets mehrere Teile eintragen.')}</p>
    <div class="sl-mrows">${(v.parts?.length ? v.parts : [{}]).map(rowHtml).join('')}</div>
    <button type="button" class="b b-sm" data-sl-madd>${ICON.plus}${t('Weiteres Teil (Set)')}</button>
    <p class="form-error" hidden></p>
    <div class="dlg-actions"><button class="b" type="button" data-close>${t('Abbrechen')}</button><button class="b b-go">${t('Übernehmen')}</button></div></form>`, { wide: true });
  if (typeof slScadRows === 'function') slScadRows(d);
  d.addEventListener('change', (e) => { if (e.target.matches('[name=ref]') && typeof slScadRows === 'function') slScadRows(d); });
  d.addEventListener('click', (e) => {
    if (e.target.closest('[data-sl-madd]')) $('.sl-mrows', d).insertAdjacentHTML('beforeend', rowHtml());
    const del = e.target.closest('[data-sl-mdel]');
    if (del) { del.closest('.sl-mrow').remove(); if (!$('.sl-mrow', d)) $('.sl-mrows', d).insertAdjacentHTML('beforeend', rowHtml()); }
  });
  $('form', d).addEventListener('submit', (e) => {
    e.preventDefault();
    const name = (ref) => $(`[name=ref] option[value="${CSS.escape(ref)}"]`, d)?.textContent || ref;
    v.parts = $$('.sl-mrow', d).map((r) => ({ ref: $('[name=ref]', r).value, qty: Number($('[name=qty]', r).value) || 1, perPlate: Number($('[name=perPlate]', r).value) || 1, ...(typeof slScadRead === 'function' ? slScadRead(r) : {}) })).filter((p) => p.ref).map((p) => ({ ...p, target: { name: name(p.ref) } }));
    arDirty();
    d.close();
    render();
  });
}

async function arSave() {
  const P = S.arDraft;
  const body = {
    name: P.name, nr: P.nr, category: P.category, short: P.short, description: P.description, specs: P.specs,
    price: arParse(P.price), weightG: P.weightG === '' || P.weightG == null ? null : arParse(P.weightG), boxId: P.boxId || null,
    images: P.images.map((x) => x.name),
    shop: { on: P.shop.on, visible: P.shop.visible, showSoldout: P.shop.showSoldout, maxQty: Number(P.shop.maxQty) || 10, generatorId: P.shop.generatorId || '' },
    variants: P.variants.map((v) => ({ id: v.id || undefined, name: v.name, color: v.color || '', sku: v.sku || '', parts: (v.parts || []).map(({ target, ...p }) => p), ...(v.id ? {} : { min: v.min || 0 }) })),
  };
  const r = await run(() => api(P.id ? `sales/items/${P.id}` : 'sales/items', { method: P.id ? 'PUT' : 'POST', body }));
  if (!r) return;
  // „Neuer Artikel daraus“: Angebot gleich mit der ersten Variante verknüpfen
  if (!P.id && S.arLinkAfter) {
    const c = S.arLinkAfter;
    await run(() => api('sales/links', { method: 'PUT', body: { channel: c.channel, key: c.key, title: c.title, variant: c.variant, listingId: c.listingId, article: r.variants[0].key } }));
    S.arLinkAfter = null;
    reload('orders');
  }
  toast(r.shop?.on ? t('Gespeichert – wird in den Shop übertragen') : t('Gespeichert'));
  await arLoad();
  const a = S.ar.articles.find((x) => x.id === r.id);
  S.arEdit = r.id;
  S.arDraft = { ...JSON.parse(JSON.stringify(a || r)), dirty: false };
  reload('sales');
  render();
  // Übertragung in den Shop läuft im Hintergrund – Ergebnis kurz danach zeigen
  if (r.shop?.on) setTimeout(async () => { await arLoad().catch(() => {}); if (S.arDraft?.id === r.id && !S.arDraft.dirty) { const n = S.ar.articles.find((x) => x.id === r.id); if (n) S.arDraft = { ...JSON.parse(JSON.stringify(n)), dirty: false }; } render(); }, 2500);
}

async function arUploadImages(list) {
  for (const f of list) {
    if (f.size > 8 * 1024 * 1024) { toast(t('{n} ist zu groß (höchstens 8 MB).', { n: f.name }), true); continue; }
    const r = await run(() => api('sales/items/images', { method: 'POST', raw: true, body: f, headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
    if (r?.name) { S.arDraft.images.push(r); arDirty(); }
  }
  render();
}

document.addEventListener('click', async (e) => {
  const el = e.target;
  if (!['articles'].includes(S.view)) return;
  const lk = el.closest('[data-ar-link]');
  if (lk) { const c = (S.ar.channels || []).filter((x) => !x.link && !x.legacy)[Number(lk.dataset.arLink)]; if (c) arLinkDialog(c); return; }
  const nf = el.closest('[data-ar-new-from]');
  if (nf) { const c = (S.ar.channels || []).filter((x) => !x.link && !x.legacy)[Number(nf.dataset.arNewFrom)]; if (c) { S.arLinkAfter = c; arOpenEdit('new', c); } return; }
  const rs = el.closest('[data-ar-restock]');
  if (rs) { e.stopPropagation(); const a = S.ar.articles.find((x) => x.id === rs.dataset.arRestock); if (a) arRestockDialog(a, rs.dataset.arRv || null); return; }
  const stk = el.closest('[data-ar-stock]');
  if (stk) { const v = S.arDraft.variants[Number(stk.dataset.arStock)]; if (v?.key) arStockDialog({ ...v, label: `${S.arDraft.name} · ${v.name}` }); return; }
  const pt = el.closest('[data-ar-parts]');
  if (pt) return arPartsDialog(Number(pt.dataset.arParts));
  const vd = el.closest('[data-ar-vdel]');
  if (vd) { S.arDraft.variants.splice(Number(vd.dataset.arVdel), 1); arDirty(); return render(); }
  const imf = el.closest('[data-ar-imgfirst]');
  if (imf) { const i = Number(imf.dataset.arImgfirst); S.arDraft.images.unshift(S.arDraft.images.splice(i, 1)[0]); arDirty(); return render(); }
  const imd = el.closest('[data-ar-imgdel]');
  if (imd) { S.arDraft.images.splice(Number(imd.dataset.arImgdel), 1); arDirty(); return render(); }
  const ed = el.closest('[data-ar-edit]');
  if (ed && !el.closest('button,a,input,label')) return arOpenEdit(ed.dataset.arEdit);
  const act = el.closest('[data-ar-act]');
  if (!act) return;
  const a = act.dataset.arAct;
  if (a === 'new') { S.arLinkAfter = null; return arOpenEdit('new'); }
  if (a === 'sync') {
    const r = await run(() => api('sales/items/sync', { method: 'POST' }));
    if (r) { toast(r.errors?.length ? t('Abgeglichen – Fehler: {e}', { e: r.errors.join('; ') }) : t('{n} Artikel mit dem Shop abgeglichen', { n: r.ok }), Boolean(r.errors?.length)); await arLoad(); render(); }
    return;
  }
  if (a === 'back') {
    if (S.arDraft?.dirty && !(await confirmBox(t('Änderungen verwerfen?'), t('Der Artikel ist noch nicht gespeichert.'), t('Verwerfen'), 'b-fault'))) return;
    S.arEdit = null; S.arDraft = null; S.arLinkAfter = null; return render();
  }
  if (a === 'save') return arSave();
  if (a === 'vadd') { const f = S.arDraft.variants[0]; S.arDraft.variants.push({ id: '', name: '', color: '#888888', sku: '', parts: f?.parts ? JSON.parse(JSON.stringify(f.parts)) : [], min: f?.min || 0, stock: 0 }); arDirty(); return render(); }
  if (a === 'delete') {
    if (!(await confirmBox(t('„{n}“ löschen?', { n: S.arDraft.name }), t('Der Artikel verschwindet auch aus dem Shop. Bestellungen behalten Name und Preis; verknüpfte Etsy-Angebote müssen neu verknüpft werden.'), t('Löschen'), 'b-fault'))) return;
    const r = await run(() => api(`sales/items/${S.arDraft.id}`, { method: 'DELETE' }));
    if (r) { S.arEdit = null; S.arDraft = null; await arLoad(); toast(t('Gelöscht')); render(); }
    return;
  }
  if (a === 'photo') {
    const refs = S.arDraft.variants.flatMap((v) => (v.parts || []).map((p) => p.ref));
    const r = await run(() => api('sales/items/photo', { method: 'POST', body: { refs } }));
    if (r?.name) { S.arDraft.images.push(r); arDirty(); toast(t('Foto übernommen')); render(); }
  }
});

document.addEventListener('input', (e) => {
  if (!S.arDraft) return;
  const f = e.target.closest('[data-arf]');
  if (f) { S.arDraft[f.dataset.arf] = f.value; return arDirty(); }
  const s = e.target.closest('[data-ars]');
  if (s && s.type !== 'checkbox') { S.arDraft.shop[s.dataset.ars] = s.value; return arDirty(); }
  const v = e.target.closest('[data-arv]');
  if (v) { const [i, k] = v.dataset.arv.split(':'); S.arDraft.variants[Number(i)][k] = v.value; arDirty(); }
});

document.addEventListener('change', (e) => {
  if (!S.arDraft) return;
  const s = e.target.closest('[data-ars]');
  if (s?.type === 'checkbox') { S.arDraft.shop[s.dataset.ars] = s.checked; arDirty(); return render(); }
  if (e.target.matches('[data-arf="boxId"]')) { S.arDraft.boxId = e.target.value; return arDirty(); }
  const up = e.target.closest('[data-ar-imgup]');
  if (up?.files?.length) { const fl = [...up.files]; up.value = ''; arUploadImages(fl); }
});

/** „Heute“: Bestellungen zum Versenden (alle Kanäle) und knapper Lagerbestand */
{
  const base = typeof portalTodoHTML === 'function' ? portalTodoHTML : () => '';
  portalTodoHTML = function () {
    let out = base();
    if (!on('sales') || S.app?.me?.role === 'operator') return out;
    const c = S.sales?.counts || {};
    if (c.versandbereit) out += todo('warn td-wide', '📦', c.versandbereit === 1 ? t('1 Bestellung zu versenden') : t('{n} Bestellungen zu versenden', { n: c.versandbereit }), '', `<button class="b b-sm b-go" data-view="eingang">${t('Ansehen')}</button>`);
    if (c.stockLow) out += todo('info td-wide', '🛒', c.stockLow === 1 ? t('1 Artikel wird knapp') : t('{n} Artikel werden knapp', { n: c.stockLow }), '', `<button class="b b-sm" data-view="salesstock">${t('Lager')}</button>`);
    return out;
  };
}

VIEW_FN.articles = vArticles;

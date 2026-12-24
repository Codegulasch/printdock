// PDF-Belege: Rechnung/Storno (PDF/A-3 mit eingebetteter E-Rechnung) und Lieferschein.
// Schrift: DejaVu Sans (eingebettet), Farbprofil: sRGB (Public Domain) – beides in lib/assets.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PDFDocument, PDFName, PDFString, PDFHexString, rgb, AFRelationship } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');

const ASSETS = path.join(__dirname, 'assets');
let assets = null;
const load = () => (assets ??= {
  regular: fs.readFileSync(path.join(ASSETS, 'DejaVuSans.ttf')),
  bold: fs.readFileSync(path.join(ASSETS, 'DejaVuSans-Bold.ttf')),
  icc: fs.readFileSync(path.join(ASSETS, 'sRGB.icc')),
});

const A4 = [595.28, 841.89];
const MM = 2.8346;
const INK = rgb(0.1, 0.12, 0.16);
const MUTED = rgb(0.4, 0.43, 0.48);
const LINE = rgb(0.78, 0.8, 0.83);
const eur = (n, cur = 'EUR') => `${(Math.round(Number(n || 0) * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ${cur === 'EUR' ? '€' : cur}`;
const dde = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
const num = (n) => String(Math.round(Number(n || 0) * 1000) / 1000).replace('.', ',');
const xmlEsc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Seite mit Schreibhilfen */
class Writer {
  constructor(doc, fonts, footer) {
    this.doc = doc;
    this.f = fonts;
    this.footer = footer;
    this.pages = [];
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.pages.push(this.page);
    this.y = A4[1] - 20 * MM;
  }

  text(t, x, y, { size = 9.5, bold = false, color = INK, right = false } = {}) {
    const font = bold ? this.f.bold : this.f.regular;
    const s = String(t ?? '');
    const w = font.widthOfTextAtSize(s, size);
    this.page.drawText(s, { x: right ? x - w : x, y, size, font, color });
    return w;
  }

  width(t, size = 9.5, bold = false) {
    return (bold ? this.f.bold : this.f.regular).widthOfTextAtSize(String(t ?? ''), size);
  }

  /** Zeilenumbruch nach Breite */
  wrap(t, maxW, size = 9.5, bold = false) {
    const out = [];
    for (const para of String(t ?? '').split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (this.width(next, size, bold) <= maxW || !line) line = next;
        else { out.push(line); line = word; }
        // sehr lange Wörter hart trennen
        while (this.width(line, size, bold) > maxW && line.length > 1) {
          let i = line.length;
          while (i > 1 && this.width(line.slice(0, i), size, bold) > maxW) i -= 1;
          out.push(line.slice(0, i));
          line = line.slice(i);
        }
      }
      out.push(line);
    }
    return out;
  }

  hline(y, x1 = 20 * MM, x2 = A4[0] - 20 * MM, thick = 0.6, color = LINE) {
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: thick, color });
  }

  /** Platz prüfen, sonst neue Seite */
  need(h) {
    if (this.y - h < 30 * MM) {
      this.newPage();
      return true;
    }
    return false;
  }

  finish() {
    const n = this.pages.length;
    this.pages.forEach((p, i) => {
      this.page = p;
      const y0 = 17 * MM;
      p.drawLine({ start: { x: 20 * MM, y: y0 + 10 }, end: { x: A4[0] - 20 * MM, y: y0 + 10 }, thickness: 0.4, color: LINE });
      const cols = this.footer || [];
      const cw = (A4[0] - 40 * MM) / Math.max(1, cols.length);
      cols.forEach((col, c) => col.flatMap((line) => this.wrap(line, cw - 6, 6.8)).forEach((line, l) => this.text(line, 20 * MM + c * cw, y0 - l * 8.5, { size: 6.8, color: MUTED })));
      if (n > 1) this.text(`Seite ${i + 1} von ${n}`, A4[0] - 20 * MM, y0 + 14, { size: 7, color: MUTED, right: true });
    });
  }
}

function footerOf(s) {
  return [
    [s.name, s.street, `${s.zip || ''} ${s.city || ''}`.trim(), s.country && s.country !== 'DE' ? s.country : ''].filter(Boolean),
    [s.email ? `E-Mail: ${s.email}` : '', s.phone ? `Telefon: ${s.phone}` : '', s.web || ''].filter(Boolean),
    [s.taxNo ? `Steuernummer: ${s.taxNo}` : '', s.vatId ? `USt-IdNr.: ${s.vatId}` : '', s.owner ? `Inhaber: ${s.owner}` : ''].filter(Boolean),
    [s.bankName || '', s.iban ? `IBAN: ${s.iban}` : '', s.bic ? `BIC: ${s.bic}` : ''].filter(Boolean),
  ].filter((c) => c.length);
}

/** Briefkopf: Absenderzeile, Empfänger, Infoblock rechts; gibt y unter dem Kopf zurück */
function letterhead(w, s, buyer, info, title) {
  const right = A4[0] - 20 * MM;
  // Absender oben rechts
  let y = A4[1] - 18 * MM;
  w.text(s.name, right, y, { size: 13, bold: true, right: true });
  y -= 13;
  for (const l of [s.street, `${s.zip || ''} ${s.city || ''}`.trim(), s.email, s.phone].filter(Boolean)) { w.text(l, right, y, { size: 8.5, color: MUTED, right: true }); y -= 10.5; }
  // Anschriftfeld (DIN 5008 Form B: 45 mm von oben, 20 mm von links)
  const ax = 20 * MM;
  let ay = A4[1] - 50 * MM;
  w.text([s.name, s.street, `${s.zip || ''} ${s.city || ''}`.trim()].filter(Boolean).join(' · '), ax, ay, { size: 7, color: MUTED });
  ay -= 16;
  const lines = [buyer.company, buyer.name && buyer.name !== buyer.company ? buyer.name : '', buyer.street, buyer.street2, `${buyer.zip || ''} ${buyer.city || ''}`.trim(), buyer.state, buyer.country && buyer.country !== 'DE' ? countryName(buyer.country) : ''].filter(Boolean);
  for (const l of lines) { w.text(l, ax, ay, { size: 10 }); ay -= 13; }
  // Infoblock
  let iy = A4[1] - 50 * MM;
  const lx = 125 * MM;
  for (const [k, v] of info.filter(([, v]) => v)) {
    w.text(k, lx, iy, { size: 8.5, color: MUTED });
    w.text(v, right, iy, { size: 8.5, right: true, bold: k === 'Rechnungsnummer' || k === 'Lieferschein' });
    iy -= 12;
  }
  w.y = Math.min(ay, iy) - 22;
  w.text(title, ax, w.y, { size: 16, bold: true });
  w.y -= 22;
}

const COUNTRY = { DE: 'Deutschland', AT: 'Österreich', CH: 'Schweiz', NL: 'Niederlande', BE: 'Belgien', LU: 'Luxemburg', FR: 'Frankreich', IT: 'Italien', ES: 'Spanien', PL: 'Polen', CZ: 'Tschechien', DK: 'Dänemark', SE: 'Schweden', FI: 'Finnland', NO: 'Norwegen', IE: 'Irland', PT: 'Portugal', GB: 'Vereinigtes Königreich', US: 'USA', CA: 'Kanada', AU: 'Australien' };
const countryName = (c) => COUNTRY[String(c || '').toUpperCase()] || c;

function xmp({ title, author, created, factur }) {
  const iso = created.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const fx = factur ? `
  <rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
   <fx:DocumentType>INVOICE</fx:DocumentType>
   <fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>
   <fx:Version>1.0</fx:Version>
   <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
   <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">
    <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
    <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
    <pdfaSchema:prefix>fx</pdfaSchema:prefix>
    <pdfaSchema:property><rdf:Seq>
     <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentFileName</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>name of the embedded XML invoice file</pdfaProperty:description></rdf:li>
     <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentType</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>INVOICE</pdfaProperty:description></rdf:li>
     <rdf:li rdf:parseType="Resource"><pdfaProperty:name>Version</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The actual version of the Factur-X XML schema</pdfaProperty:description></rdf:li>
     <rdf:li rdf:parseType="Resource"><pdfaProperty:name>ConformanceLevel</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The conformance level of the embedded Factur-X data</pdfaProperty:description></rdf:li>
    </rdf:Seq></pdfaSchema:property>
   </rdf:li></rdf:Bag></pdfaExtension:schemas>
  </rdf:Description>` : '';
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:format>application/pdf</dc:format>
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(title)}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>${xmlEsc(author)}</rdf:li></rdf:Seq></dc:creator>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>PrintDock</xmp:CreatorTool><xmp:CreateDate>${iso}</xmp:CreateDate><xmp:ModifyDate>${iso}</xmp:ModifyDate><xmp:MetadataDate>${iso}</xmp:MetadataDate></rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>PrintDock</pdf:Producer></rdf:Description>${fx}
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/** Leeres Dokument mit Schrift, PDF/A-Metadaten und Farbprofil */
async function newDoc({ title, author, created = new Date(), factur = false }) {
  const a = load();
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit);
  const fonts = { regular: await doc.embedFont(a.regular, { subset: true }), bold: await doc.embedFont(a.bold, { subset: true }) };
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.setAuthor(author);
  doc.setCreator('PrintDock');
  doc.setProducer('PrintDock');
  doc.setCreationDate(created);
  doc.setModificationDate(created);
  doc.setLanguage('de-DE');
  const ctx = doc.context;
  const meta = ctx.stream(xmp({ title, author, created, factur }), { Type: 'Metadata', Subtype: 'XML' });
  doc.catalog.set(PDFName.of('Metadata'), ctx.register(meta));
  const icc = ctx.flateStream(a.icc, { N: 3 });
  const intent = ctx.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'), Info: PDFString.of('sRGB IEC61966-2.1'), DestOutputProfile: ctx.register(icc) });
  doc.catalog.set(PDFName.of('OutputIntents'), ctx.obj([ctx.register(intent)]));
  const id = crypto.createHash('md5').update(`${title}|${created.toISOString()}`).digest('hex');
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)]);
  return { doc, fonts };
}

// ------------------------------------------------------------------ Rechnung / Storno

async function invoicePdf(inv, { xml = null } = {}) {
  const s = inv.seller;
  const storno = inv.type === 'storno';
  const title = `${storno ? 'Stornorechnung' : 'Rechnung'} ${inv.number}`;
  const created = new Date(inv.createdAt || Date.now());
  const { doc, fonts } = await newDoc({ title, author: s.name, created, factur: Boolean(xml) });
  const w = new Writer(doc, fonts, footerOf(s));
  const cur = inv.currency || 'EUR';
  const sg = storno ? -1 : 1;

  letterhead(w, s, inv.buyer, [
    ['Rechnungsnummer', inv.number],
    ['Rechnungsdatum', dde(inv.date)],
    ['Leistungsdatum', inv.serviceDate && inv.serviceDate !== inv.date ? dde(inv.serviceDate) : `${dde(inv.date)}`],
    storno ? ['Storno zu', `${inv.refNumber} vom ${dde(inv.refDate)}`] : null,
    inv.source?.extNumber ? ['Bestellung', `${inv.source.channelLabel || ''} ${inv.source.extNumber}`.trim()] : null,
    inv.customerNo ? ['Kundennummer', inv.customerNo] : null,
    inv.buyer.vatId ? ['USt-IdNr. Kunde', inv.buyer.vatId] : null,
  ].filter(Boolean), storno ? 'Stornorechnung' : 'Rechnung');

  const L = 20 * MM;
  const R = A4[0] - 20 * MM;
  if (inv.intro) {
    for (const l of w.wrap(inv.intro, R - L)) { w.text(l, L, w.y); w.y -= 12; }
    w.y -= 6;
  }
  // Tabelle
  const showTax = !s.smallBusiness;
  const col = { pos: L, qty: L + 22, desc: L + 82, unit: R - 150, tax: R - 78, sum: R };
  const head = () => {
    w.text('Pos.', col.pos, w.y, { size: 8, bold: true, color: MUTED });
    w.text('Menge', col.qty, w.y, { size: 8, bold: true, color: MUTED });
    w.text('Bezeichnung', col.desc, w.y, { size: 8, bold: true, color: MUTED });
    w.text(inv.priceMode === 'net' ? 'Einzelpreis netto' : 'Einzelpreis', col.unit, w.y, { size: 8, bold: true, color: MUTED, right: true });
    if (showTax) w.text('USt.', col.tax, w.y, { size: 8, bold: true, color: MUTED, right: true });
    w.text('Gesamt', col.sum, w.y, { size: 8, bold: true, color: MUTED, right: true });
    w.y -= 6;
    w.hline(w.y, L, R, 0.8, INK);
    w.y -= 13;
  };
  head();
  inv.lines.forEach((l, i) => {
    const desc = w.wrap(l.title, col.unit - 70 - col.desc);
    const extra = l.detail ? w.wrap(l.detail, col.unit - 70 - col.desc, 8) : [];
    const h = desc.length * 12 + extra.length * 10 + 6;
    if (w.need(h + 10)) head();
    const unit = inv.priceMode === 'net' ? l.unitNet : l.unitGross;
    const total = inv.priceMode === 'net' ? l.net : l.gross;
    w.text(String(i + 1), col.pos, w.y);
    w.text(`${num(l.qty)} ${l.unit || 'Stk.'}`, col.qty, w.y);
    desc.forEach((d, k) => w.text(d, col.desc, w.y - k * 12));
    extra.forEach((d, k) => w.text(d, col.desc, w.y - desc.length * 12 - k * 10, { size: 8, color: MUTED }));
    w.text(eur(sg * unit, cur), col.unit, w.y, { right: true });
    if (showTax) w.text(`${num(l.taxRate)} %`, col.tax, w.y, { right: true });
    w.text(eur(sg * total, cur), col.sum, w.y, { right: true });
    w.y -= h;
    w.hline(w.y + 8, L, R);
    w.y -= 4;
  });
  // Summen
  w.need(90);
  w.y -= 6;
  const sx = R - 190;
  const sumRow = (k, v, bold = false) => { w.text(k, sx, w.y, { bold }); w.text(v, R, w.y, { right: true, bold }); w.y -= 14; };
  if (showTax) {
    sumRow('Summe netto', eur(sg * inv.totals.net, cur));
    for (const r of inv.totals.byRate) sumRow(`zzgl. USt. ${num(r.rate)} % auf ${eur(sg * r.net, cur)}`, eur(sg * r.tax, cur));
  }
  w.hline(w.y + 9, sx, R, 0.8, INK);
  sumRow(storno ? 'Gutschrift gesamt' : 'Rechnungsbetrag', eur(sg * inv.totals.gross, cur), true);
  w.y -= 10;
  // Hinweise
  const notes = [];
  if (s.smallBusiness) notes.push('Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.');
  if (storno) notes.push(`Diese Stornorechnung hebt die Rechnung ${inv.refNumber} vom ${dde(inv.refDate)} vollständig auf.`);
  if (inv.paymentInfo) notes.push(inv.paymentInfo);
  if (inv.note) notes.push(inv.note);
  if (inv.outro) notes.push(inv.outro);
  for (const n of notes) {
    const ls = w.wrap(n, R - L);
    w.need(ls.length * 12 + 6);
    for (const l of ls) { w.text(l, L, w.y); w.y -= 12; }
    w.y -= 6;
  }
  w.finish();

  if (xml) {
    await doc.attach(Buffer.from(xml, 'utf8'), 'factur-x.xml', {
      mimeType: 'text/xml',
      description: 'Factur-X/ZUGFeRD Rechnungsdaten (EN 16931)',
      creationDate: created,
      modificationDate: created,
      afRelationship: AFRelationship.Alternative,
    });
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

// ------------------------------------------------------------------ Lieferschein

async function deliveryNotePdf({ seller, order, number, invoiceNumber = '' }) {
  const s = seller;
  const created = new Date();
  const { doc, fonts } = await newDoc({ title: `Lieferschein ${number}`, author: s.name, created });
  const w = new Writer(doc, fonts, footerOf(s));
  letterhead(w, s, order.buyer || {}, [
    ['Lieferschein', number],
    ['Datum', dde(created.toISOString())],
    ['Bestellung', `${order.channelLabel || ''} ${order.number}`.trim()],
    ['Bestelldatum', dde(order.createdAt)],
    invoiceNumber ? ['Rechnung', invoiceNumber] : null,
  ].filter(Boolean), 'Lieferschein');
  const L = 20 * MM;
  const R = A4[0] - 20 * MM;
  const head = () => {
    w.text('Pos.', L, w.y, { size: 8, bold: true, color: MUTED });
    w.text('Menge', L + 26, w.y, { size: 8, bold: true, color: MUTED });
    w.text('Artikel', L + 76, w.y, { size: 8, bold: true, color: MUTED });
    w.text('✓', R, w.y, { size: 8, bold: true, color: MUTED, right: true });
    w.y -= 6; w.hline(w.y, L, R, 0.8, INK); w.y -= 13;
  };
  head();
  (order.items || []).forEach((it, i) => {
    const desc = w.wrap(it.title, R - L - 110);
    const extra = [it.variant, it.personalization ? `Personalisierung: ${it.personalization}` : '', it.sku ? `Art.-Nr. ${it.sku}` : ''].filter(Boolean).flatMap((e) => w.wrap(e, R - L - 110, 8));
    const h = desc.length * 12 + extra.length * 10 + 6;
    if (w.need(h + 10)) head();
    w.text(String(i + 1), L, w.y);
    w.text(`${it.qty} Stk.`, L + 26, w.y, { bold: true });
    desc.forEach((d, k) => w.text(d, L + 76, w.y - k * 12));
    extra.forEach((d, k) => w.text(d, L + 76, w.y - desc.length * 12 - k * 10, { size: 8, color: MUTED }));
    w.page.drawRectangle({ x: R - 9, y: w.y - 2, width: 9, height: 9, borderColor: INK, borderWidth: 0.6 });
    w.y -= h; w.hline(w.y + 8, L, R); w.y -= 4;
  });
  w.y -= 10;
  const notes = [order.note ? `Nachricht: ${order.note}` : '', order.gift ? `Geschenk${order.giftMessage ? `: ${order.giftMessage}` : ''}` : '', 'Vielen Dank für deine Bestellung!'].filter(Boolean);
  for (const n of notes) { const ls = w.wrap(n, R - L); w.need(ls.length * 12); for (const l of ls) { w.text(l, L, w.y); w.y -= 12; } w.y -= 6; }
  w.finish();
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

module.exports = { invoicePdf, deliveryNotePdf, eur, dde, countryName };

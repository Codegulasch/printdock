// Rechnungen nach GoBD
//
//   Entwurf (frei änderbar, löschbar, ohne Nummer)
//     └─ Festschreiben: fortlaufende Nummer, PDF/A-3 mit E-Rechnung (Factur-X/ZUGFeRD EN 16931),
//        Eintrag im Belegjournal (nur anhängen, Hash-Kette über alle Belege und Dateien)
//          └─ Korrektur nur per Stornorechnung (eigener Beleg mit eigener Nummer) + neue Rechnung
//
// Festgeschriebene Belege lassen sich über PrintDock weder ändern noch löschen. Zahlungseingang
// („bezahlt“) ist kein Teil des Belegs und wird getrennt geführt.
//
// Ablage im Datenordner:
//   rechnungen.json            Firma, Einstellungen, Entwürfe, Zahlungsstatus, Zähler
//   belege/journal.jsonl       Belegjournal (eine Zeile je Beleg, Hash-Kette)
//   belege/<Jahr>/<Nr>.pdf|xml Rechnung als PDF/A-3 und E-Rechnung (XRechnung, CII)

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { store, DATA_DIR } = require('./store');
const pdf = require('./pdf');
const { buildCII } = require('./einvoice');

const DIR = path.join(DATA_DIR, 'belege');
const JOURNAL = path.join(DIR, 'journal.jsonl');
fs.mkdirSync(DIR, { recursive: true });

const db = store('rechnungen.json', {});
const d = db.data;
d.company ??= { name: '', owner: '', street: '', zip: '', city: '', country: 'DE', email: '', phone: '', web: '', taxNo: '', vatId: '', smallBusiness: true, bankName: '', iban: '', bic: '', bankOwner: '' };
d.settings = {
  numberFormat: 'RE-{JJJJ}-{NNNN}',
  deliveryFormat: 'LS-{JJJJ}-{NNNN}',
  taxRate: 19,
  paymentTerms: '',
  dueDays: 14,
  intro: '',
  outro: 'Vielen Dank für deinen Einkauf!',
  autoInvoice: 'off', // off | draft (bei Eingang) | ship (beim Versenden festschreiben)
  xrechnung: false,
  datev: { skr: '03', consultant: '', client: '', fyStart: '01-01', accountLength: 4, debtor: '10000', revenue19: '', revenue7: '', revenueSmall: '' },
  ...(d.settings || {}),
};
d.settings.datev = { skr: '03', consultant: '', client: '', fyStart: '01-01', accountLength: 4, debtor: '10000', revenue19: '', revenue7: '', revenueSmall: '', ...(d.settings.datev || {}) };
d.drafts ??= [];
d.status ??= {}; // Beleg-ID -> { paidAt, paidHow, cancelledBy }
d.counters ??= {}; // Nummernkreis -> letzte Nummer
d.deliveryCounters ??= {};

const ACCOUNTS = { '03': { revenue19: '8400', revenue7: '8300', revenueSmall: '8195' }, '04': { revenue19: '4400', revenue7: '4300', revenueSmall: '4185' } };
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const r2 = (n) => Math.round((Number(n) || 0) * 100 + Number.EPSILON * 100) / 100;
const httpError = (status, message) => Object.assign(new Error(message), { status });
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '_');
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);

// ------------------------------------------------------------------ Journal

let journalCache = null;
function journal() {
  if (journalCache) return journalCache;
  let lines = [];
  try { lines = fs.readFileSync(JOURNAL, 'utf8').split('\n').filter(Boolean); } catch { lines = []; }
  journalCache = lines.map((l) => { try { return JSON.parse(l); } catch { return { broken: true, raw: l }; } });
  return journalCache;
}

function appendJournal(rec) {
  const fd = fs.openSync(JOURNAL, 'a');
  try {
    fs.writeSync(fd, `${JSON.stringify(rec)}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  journal().push(rec);
}

const lastHash = () => { const j = journal(); return j.length ? j[j.length - 1].hash || '' : ''; };
const recordHash = (rec) => { const { hash, ...rest } = rec; return sha(`${rec.prevHash || ''}|${JSON.stringify(rest)}`); };

// ------------------------------------------------------------------ Nummernkreise

function formatNumber(fmt, date, n) {
  const y = date.slice(0, 4);
  return fmt.replace(/\{JJJJ\}|\{YYYY\}/g, y).replace(/\{JJ\}|\{YY\}/g, y.slice(2)).replace(/\{MM\}/g, date.slice(5, 7))
    .replace(/\{(N+)\}/g, (_, ns) => String(n).padStart(ns.length, '0'));
}
/** Schlüssel des Zählers: Jahr, wenn das Format das Jahr enthält, sonst fortlaufend */
const seriesKey = (fmt, date) => (/\{(JJJJ|YYYY|JJ|YY)\}/.test(fmt) ? `${fmt}|${date.slice(0, 4)}` : fmt);

/** Zähler aus dem Journal nachziehen (falls PrintDock mitten im Festschreiben abgebrochen wurde) */
function reconcile() {
  const fmt = d.settings.numberFormat;
  for (const rec of journal()) {
    if (!rec.number || !rec.series) continue;
    if ((d.counters[rec.series] || 0) < rec.seq) d.counters[rec.series] = rec.seq;
  }
  db.save();
  return fmt;
}
reconcile();

// ------------------------------------------------------------------ Rechnen

/** Positionen und Summen berechnen. Preise brutto (Standard, z. B. Etsy) oder netto. */
function compute(inv, company = d.company) {
  const small = Boolean(company.smallBusiness);
  const mode = inv.priceMode === 'net' ? 'net' : 'gross';
  const lines = (inv.lines || []).map((l) => {
    const qty = Number(l.qty) || 0;
    const rate = small ? 0 : (Number.isFinite(Number(l.taxRate)) ? Number(l.taxRate) : d.settings.taxRate);
    const unit = Number(l.unitPrice ?? (mode === 'net' ? l.unitNet : l.unitGross)) || 0;
    const unitGross = mode === 'gross' ? unit : r2(unit * (1 + rate / 100));
    const unitNet = mode === 'net' ? unit : r2(unit / (1 + rate / 100));
    const gross = mode === 'gross' ? r2(unit * qty) : null;
    const netL = mode === 'net' ? r2(unit * qty) : null;
    return { title: str(l.title, 300), detail: str(l.detail, 500), sku: str(l.sku, 60), qty, unit: str(l.unit, 10) || 'Stk.', unitCode: l.unitCode || 'H87', taxRate: rate, unitGross, unitNet, gross, net: netL };
  });
  // Steuer je Satz aus der Summe (nicht je Zeile), damit Rundungen stimmen
  const rates = [...new Set(lines.map((l) => l.taxRate))].sort((a, b) => b - a);
  const byRate = rates.map((rate) => {
    const ls = lines.filter((l) => l.taxRate === rate);
    if (mode === 'gross') {
      const gross = r2(ls.reduce((a, l) => a + l.gross, 0));
      const net = r2(gross / (1 + rate / 100));
      return { rate, net, tax: r2(gross - net), gross };
    }
    const net = r2(ls.reduce((a, l) => a + l.net, 0));
    const tax = r2(net * rate / 100);
    return { rate, net, tax, gross: r2(net + tax) };
  });
  // Zeilennetto/-brutto ergänzen; Rundungsrest landet in der größten Zeile je Satz (Summe der Zeilen = Basis)
  for (const r of byRate) {
    const ls = lines.filter((l) => l.taxRate === r.rate);
    if (mode === 'gross') {
      for (const l of ls) l.net = r2(l.gross / (1 + r.rate / 100));
      const diff = r2(r.net - ls.reduce((a, l) => a + l.net, 0));
      if (diff && ls.length) ls.reduce((m, l) => (Math.abs(l.gross) > Math.abs(m.gross) ? l : m)).net = r2(ls.reduce((m, l) => (Math.abs(l.gross) > Math.abs(m.gross) ? l : m)).net + diff);
    } else {
      for (const l of ls) l.gross = r2(l.net * (1 + r.rate / 100));
    }
  }
  const totals = { net: r2(byRate.reduce((a, r) => a + r.net, 0)), tax: r2(byRate.reduce((a, r) => a + r.tax, 0)), gross: r2(byRate.reduce((a, r) => a + r.gross, 0)), byRate };
  return { lines, totals, priceMode: mode };
}

// ------------------------------------------------------------------ Klasse

class Invoices {
  /** ctx: { broadcast(), audit(entry) } */
  constructor(ctx = {}) {
    this.ctx = ctx;
  }

  save() {
    db.save();
    this.ctx.broadcast?.('invoices', null);
  }

  // ---------------- Firma und Einstellungen

  view() {
    const j = journal();
    return {
      company: d.company,
      settings: d.settings,
      defaults: ACCOUNTS[d.settings.datev.skr] || ACCOUNTS['03'],
      counts: { drafts: d.drafts.length, total: j.length, open: j.filter((r) => r.type === 'rechnung' && !d.status[r.id]?.paidAt && !d.status[r.id]?.cancelledBy).length },
      missing: this.missingCompany(),
      next: formatNumber(d.settings.numberFormat, today(), (d.counters[seriesKey(d.settings.numberFormat, today())] || 0) + 1),
    };
  }

  missingCompany(c = d.company) {
    const m = [];
    if (!c.name) m.push('Name/Firma');
    if (!c.street || !c.zip || !c.city) m.push('Anschrift');
    if (!c.taxNo && !c.vatId) m.push('Steuernummer oder USt-IdNr.');
    return m;
  }

  saveCompany(body = {}) {
    const c = d.company;
    for (const k of ['name', 'owner', 'street', 'zip', 'city', 'email', 'phone', 'web', 'taxNo', 'vatId', 'bankName', 'iban', 'bic', 'bankOwner', 'contact']) if (body[k] !== undefined) c[k] = str(body[k], 200);
    if (body.country !== undefined) c.country = str(body.country, 2).toUpperCase() || 'DE';
    if (body.smallBusiness !== undefined) c.smallBusiness = Boolean(body.smallBusiness);
    if (c.iban) c.iban = c.iban.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();
    this.save();
    return this.view();
  }

  saveSettings(body = {}) {
    const s = d.settings;
    if (body.numberFormat !== undefined) {
      const f = str(body.numberFormat, 40);
      if (!/\{N+\}/.test(f)) throw httpError(400, 'Das Format braucht einen Zähler, z. B. {NNNN}');
      s.numberFormat = f;
    }
    if (body.deliveryFormat !== undefined) {
      const f = str(body.deliveryFormat, 40);
      if (!/\{N+\}/.test(f)) throw httpError(400, 'Das Format braucht einen Zähler, z. B. {NNNN}');
      s.deliveryFormat = f;
    }
    if (body.taxRate !== undefined) s.taxRate = [0, 7, 19].includes(Number(body.taxRate)) ? Number(body.taxRate) : Math.max(0, Math.min(30, Number(body.taxRate) || 19));
    if (body.dueDays !== undefined) s.dueDays = Math.max(0, Math.min(120, Math.round(Number(body.dueDays) || 0)));
    for (const k of ['paymentTerms', 'intro', 'outro']) if (body[k] !== undefined) s[k] = str(body[k], 1000);
    if (body.autoInvoice !== undefined) s.autoInvoice = ['off', 'draft', 'ship'].includes(body.autoInvoice) ? body.autoInvoice : 'off';
    if (body.xrechnung !== undefined) s.xrechnung = Boolean(body.xrechnung);
    if (body.datev) {
      const x = body.datev;
      const dv = s.datev;
      if (x.skr !== undefined) dv.skr = x.skr === '04' ? '04' : '03';
      for (const k of ['consultant', 'client', 'debtor', 'revenue19', 'revenue7', 'revenueSmall']) if (x[k] !== undefined) dv[k] = String(x[k]).replace(/\D/g, '').slice(0, 9);
      if (x.fyStart !== undefined && /^\d{2}-\d{2}$/.test(x.fyStart)) dv.fyStart = x.fyStart;
      if (x.accountLength !== undefined) dv.accountLength = Math.max(4, Math.min(8, Number(x.accountLength) || 4));
    }
    this.save();
    return this.view();
  }

  // ---------------- Entwürfe

  draftFromOrder(order, { customer = null } = {}) {
    const exists = d.drafts.find((x) => x.source?.salesOrderId === order.id);
    if (exists) return exists;
    if (journal().some((r) => r.type === 'rechnung' && r.source?.salesOrderId === order.id && !d.status[r.id]?.cancelledBy)) throw httpError(409, 'Für diese Bestellung gibt es schon eine Rechnung');
    const lines = (order.items || []).map((it) => ({
      title: it.title,
      detail: [it.variant, it.personalization ? `Personalisierung: ${it.personalization}` : ''].filter(Boolean).join(' · '),
      sku: it.sku || '',
      qty: it.qty,
      unitPrice: it.price,
    }));
    if (order.shipping) lines.push({ title: 'Versand', detail: '', qty: 1, unitPrice: order.shipping, unit: 'pausch.', unitCode: 'C62' });
    const draft = {
      id: uid(),
      createdAt: now(),
      priceMode: 'gross',
      date: today(),
      serviceDate: (order.shippedAt || '').slice(0, 10) || today(),
      buyer: { name: order.buyer?.name || '', company: customer?.company || '', street: order.buyer?.street || '', street2: order.buyer?.street2 || '', zip: order.buyer?.zip || '', city: order.buyer?.city || '', state: order.buyer?.state || '', country: order.buyer?.country || 'DE', email: order.buyer?.email || customer?.email || '', vatId: customer?.vatId || '' },
      customerNo: customer?.nr || '',
      customerId: customer?.id || null,
      lines,
      paid: Boolean(order.paid),
      paymentInfo: order.paid ? `Bereits bezahlt über ${order.channelLabel || 'den Shop'}${order.createdAt ? ` am ${pdf.dde(order.createdAt.slice(0, 10))}` : ''}.` : '',
      note: '',
      currency: order.currency || 'EUR',
      source: { salesOrderId: order.id, channel: order.channel, channelLabel: order.channelLabel, extNumber: order.number },
    };
    const c = compute(draft);
    const diff = r2((Number(order.total) || 0) - c.totals.gross);
    draft.warnings = [];
    if (order.total && Math.abs(diff) >= 0.01) {
      if (diff < 0) draft.lines.push({ title: 'Rabatt laut Bestellung', qty: 1, unitPrice: diff, unit: 'pausch.', unitCode: 'C62' });
      else draft.warnings.push(`Die Bestellung ist ${pdf.eur(diff)} höher als die Positionen (z. B. vom Marktplatz eingezogene Steuer). Bitte prüfen.`);
    }
    if (draft.currency !== 'EUR') draft.warnings.push(`Währung ${draft.currency}: Rechnung wird in dieser Währung erstellt – für die Buchhaltung ggf. Umrechnung beachten.`);
    d.drafts.push(draft);
    this.save();
    return draft;
  }

  newDraft(body = {}) {
    const draft = { id: uid(), createdAt: now(), priceMode: 'gross', date: today(), serviceDate: today(), buyer: { country: 'DE' }, lines: [], paid: false, paymentInfo: '', note: '', currency: 'EUR', source: null, warnings: [] };
    d.drafts.push(draft);
    if (Object.keys(body).length) return this.saveDraft(draft.id, body);
    this.save();
    return draft;
  }

  draft(id) {
    const x = d.drafts.find((y) => y.id === id);
    if (!x) throw httpError(404, 'Entwurf nicht gefunden');
    return x;
  }

  draftView(x) {
    return { ...x, ...compute(x), status: 'entwurf' };
  }

  saveDraft(id, body = {}) {
    const x = this.draft(id);
    if (body.buyer) {
      const b = body.buyer;
      x.buyer = Object.fromEntries(['name', 'company', 'street', 'street2', 'zip', 'city', 'state', 'email', 'vatId'].map((k) => [k, str(b[k] ?? x.buyer?.[k], 200)]));
      x.buyer.country = str(b.country ?? x.buyer?.country ?? 'DE', 2).toUpperCase() || 'DE';
    }
    if (Array.isArray(body.lines)) {
      x.lines = body.lines.slice(0, 200).map((l) => ({ title: str(l.title, 300), detail: str(l.detail, 500), sku: str(l.sku, 60), qty: Number(String(l.qty).replace(',', '.')) || 0, unitPrice: Number(String(l.unitPrice).replace(',', '.')) || 0, unit: str(l.unit, 10) || 'Stk.', unitCode: l.unitCode || 'H87', ...(l.taxRate !== undefined && l.taxRate !== '' ? { taxRate: Number(l.taxRate) } : {}) }));
    }
    for (const k of ['date', 'serviceDate', 'dueDate']) if (body[k] !== undefined) x[k] = isoDate(body[k]) || (k === 'dueDate' ? null : x[k]);
    for (const k of ['note', 'paymentInfo', 'intro', 'outro']) if (body[k] !== undefined) x[k] = str(body[k], 1000);
    if (body.customerNo !== undefined) x.customerNo = str(body.customerNo, 30);
    if (body.priceMode !== undefined) x.priceMode = body.priceMode === 'net' ? 'net' : 'gross';
    if (body.paid !== undefined) x.paid = Boolean(body.paid);
    x.updatedAt = now();
    this.save();
    return this.draftView(x);
  }

  deleteDraft(id) {
    this.draft(id);
    d.drafts = d.drafts.filter((x) => x.id !== id);
    this.save();
  }

  // ---------------- Festschreiben

  checkDraft(x) {
    const problems = this.missingCompany().map((m) => `Firma: ${m} fehlt (Rechnungen → Einstellungen)`);
    if (!x.buyer?.name && !x.buyer?.company) problems.push('Name des Kunden fehlt');
    if (!x.buyer?.street || !x.buyer?.city) problems.push('Anschrift des Kunden fehlt');
    if (!x.lines?.length) problems.push('Keine Positionen');
    if ((x.lines || []).some((l) => !l.title || !l.qty)) problems.push('Jede Position braucht Bezeichnung und Menge');
    if (!isoDate(x.date)) problems.push('Rechnungsdatum fehlt');
    if (isoDate(x.date) && x.date > today()) problems.push('Rechnungsdatum liegt in der Zukunft');
    // Fortlaufende Nummern: Datum darf nicht vor der letzten Rechnung desselben Nummernkreises liegen
    const last = [...journal()].reverse().find((r) => r.series === seriesKey(d.settings.numberFormat, x.date || today()));
    if (last && x.date < last.date) problems.push(`Rechnungsdatum liegt vor der letzten Rechnung ${last.number} (${pdf.dde(last.date)})`);
    const c = compute(x);
    if (c.totals.gross <= 0) problems.push('Rechnungsbetrag muss größer als 0 sein');
    return problems;
  }

  /** Beleg erzeugen, Dateien schreiben, im Journal festhalten */
  async commit(base, { type = 'rechnung', who = null } = {}) {
    const fmt = d.settings.numberFormat;
    const date = base.date;
    const series = seriesKey(fmt, date);
    const seq = (d.counters[series] || 0) + 1;
    const number = formatNumber(fmt, date, seq);
    if (journal().some((r) => r.number === number)) throw httpError(409, `Nummer ${number} ist schon vergeben – Zähler prüfen`);
    const c = compute(base, d.company);
    const rec = {
      id: uid(),
      number,
      series,
      seq,
      type,
      date,
      serviceDate: base.serviceDate || date,
      dueDate: base.dueDate || (type === 'rechnung' && !base.paid && d.settings.dueDays ? new Date(Date.parse(`${date}T12:00:00Z`) + d.settings.dueDays * 864e5).toISOString().slice(0, 10) : null),
      refId: base.refId || null,
      refNumber: base.refNumber || null,
      refDate: base.refDate || null,
      seller: { ...d.company },
      buyer: { ...base.buyer },
      customerNo: base.customerNo || '',
      customerId: base.customerId || null,
      priceMode: c.priceMode,
      lines: c.lines,
      totals: c.totals,
      currency: base.currency || 'EUR',
      paid: Boolean(base.paid),
      paymentInfo: base.paymentInfo || '',
      paymentTerms: d.settings.paymentTerms || '',
      intro: base.intro ?? d.settings.intro ?? '',
      outro: base.outro ?? (type === 'rechnung' ? d.settings.outro : '') ?? '',
      note: base.note || '',
      source: base.source || null,
      createdAt: now(),
      createdBy: who || null,
      files: {},
      prevHash: lastHash(),
    };
    if (type === 'rechnung' && !rec.paid && !rec.paymentInfo) {
      rec.paymentInfo = [d.settings.paymentTerms, rec.dueDate ? `Bitte überweise den Betrag bis zum ${pdf.dde(rec.dueDate)} unter Angabe der Rechnungsnummer${rec.seller.iban ? ' auf das unten genannte Konto' : ''}.` : ''].filter(Boolean).join(' ');
    }
    // Dateien
    const year = date.slice(0, 4);
    const dir = path.join(DIR, year);
    fs.mkdirSync(dir, { recursive: true });
    const xml = buildCII(rec, 'zugferd');
    const pdfBuf = await pdf.invoicePdf(rec, { xml });
    const files = { pdf: { name: `${year}/${safeName(number)}.pdf`, buf: pdfBuf } };
    // XRechnung braucht E-Mail-Adressen von Verkäufer und Käufer (elektronische Adresse, BT-34/BT-49)
    if ((d.settings.xrechnung || rec.buyer.vatId || rec.buyer.company) && rec.seller.email && rec.buyer.email) files.xml = { name: `${year}/${safeName(number)}.xml`, buf: Buffer.from(buildCII(rec, 'xrechnung'), 'utf8') };
    for (const [k, f] of Object.entries(files)) {
      const target = path.join(DIR, f.name);
      if (fs.existsSync(target)) throw httpError(409, `Datei ${f.name} gibt es schon – nichts überschrieben`);
      fs.writeFileSync(target, f.buf, { flag: 'wx' });
      if (process.platform !== 'win32') { try { fs.chmodSync(target, 0o444); } catch { /* Dateisystem ohne Rechte (z. B. SMB) */ } }
      rec.files[k] = { name: f.name, sha256: sha(f.buf), size: f.buf.length };
    }
    rec.hash = recordHash(rec);
    appendJournal(rec);
    d.counters[series] = seq;
    if (rec.paid) d.status[rec.id] = { ...(d.status[rec.id] || {}), paidAt: now(), paidHow: rec.source?.channelLabel || 'bezahlt' };
    this.ctx.audit?.({ action: type === 'storno' ? 'storno' : 'festschreiben', number, gross: rec.totals.gross });
    return rec;
  }

  async finalize(id, { who = null } = {}) {
    const x = this.draft(id);
    const problems = this.checkDraft(x);
    if (problems.length) throw httpError(400, problems.join(' · '));
    if (x.source?.salesOrderId && journal().some((r) => r.type === 'rechnung' && r.source?.salesOrderId === x.source.salesOrderId && !d.status[r.id]?.cancelledBy)) throw httpError(409, 'Für diese Bestellung gibt es schon eine Rechnung');
    const rec = await this.commit(x, { who });
    d.drafts = d.drafts.filter((y) => y.id !== id);
    this.save();
    return this.recordView(rec);
  }

  async cancel(id, { reason = '', who = null } = {}) {
    const orig = journal().find((r) => r.id === id);
    if (!orig) throw httpError(404, 'Rechnung nicht gefunden');
    if (orig.type !== 'rechnung') throw httpError(400, 'Nur Rechnungen lassen sich stornieren');
    if (d.status[id]?.cancelledBy) throw httpError(409, 'Rechnung ist schon storniert');
    const base = {
      date: today() < orig.date ? orig.date : today(),
      serviceDate: orig.serviceDate,
      buyer: orig.buyer,
      customerNo: orig.customerNo,
      customerId: orig.customerId,
      priceMode: orig.priceMode,
      lines: orig.lines.map((l) => ({ title: l.title, detail: l.detail, sku: l.sku, qty: l.qty, unitPrice: orig.priceMode === 'net' ? l.unitNet : l.unitGross, unit: l.unit, unitCode: l.unitCode, taxRate: l.taxRate })),
      currency: orig.currency,
      paid: false,
      paymentInfo: orig.paid ? 'Der Betrag wird erstattet bzw. wurde über den Shop erstattet.' : '',
      intro: '',
      outro: '',
      note: str(reason, 500),
      refId: orig.id,
      refNumber: orig.number,
      refDate: orig.date,
      source: orig.source,
    };
    // Kleinunternehmer-Status des Originals übernehmen (Storno muss spiegeln, was berechnet wurde)
    const saveSmall = d.company.smallBusiness;
    d.company.smallBusiness = Boolean(orig.seller.smallBusiness);
    let rec;
    try { rec = await this.commit(base, { type: 'storno', who }); } finally { d.company.smallBusiness = saveSmall; }
    d.status[id] = { ...(d.status[id] || {}), cancelledBy: rec.id, cancelledNumber: rec.number };
    this.save();
    return this.recordView(rec);
  }

  setPaid(id, paid = true, how = '') {
    const r = journal().find((x) => x.id === id);
    if (!r) throw httpError(404, 'Rechnung nicht gefunden');
    d.status[id] = { ...(d.status[id] || {}), paidAt: paid ? now() : null, paidHow: paid ? str(how, 60) || 'Zahlung' : null };
    this.save();
    return this.recordView(r);
  }

  // ---------------- Lesen

  recordView(r) {
    const st = d.status[r.id] || {};
    const status = r.type === 'storno' ? 'storno' : st.cancelledBy ? 'storniert' : st.paidAt ? 'bezahlt' : 'offen';
    const { prevHash, hash, ...rest } = r;
    return { ...rest, status, paidAt: st.paidAt || null, paidHow: st.paidHow || null, cancelledNumber: st.cancelledNumber || null, hashShort: (hash || '').slice(0, 12) };
  }

  list({ q = '', from = '', to = '', status = '' } = {}) {
    const ql = String(q).toLowerCase();
    const recs = journal().filter((r) => !r.broken).map((r) => this.recordView(r))
      .filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && (!status || r.status === status))
      .filter((r) => !ql || [r.number, r.buyer?.name, r.buyer?.company, r.source?.extNumber].some((v) => String(v || '').toLowerCase().includes(ql)))
      .reverse();
    return { drafts: d.drafts.map((x) => this.draftView(x)).reverse(), records: recs };
  }

  get(id) {
    const r = journal().find((x) => x.id === id);
    if (r) return this.recordView(r);
    return this.draftView(this.draft(id));
  }

  forOrder(salesOrderId) {
    const recs = journal().filter((r) => r.source?.salesOrderId === salesOrderId).map((r) => this.recordView(r));
    const draft = d.drafts.find((x) => x.source?.salesOrderId === salesOrderId);
    return { records: recs, draft: draft ? { id: draft.id } : null, active: recs.find((r) => r.type === 'rechnung' && r.status !== 'storniert') || null };
  }

  /** Datei eines festgeschriebenen Belegs (mit Prüfung gegen den Hash im Journal) */
  file(id, kind = 'pdf') {
    const r = journal().find((x) => x.id === id);
    if (!r) throw httpError(404, 'Rechnung nicht gefunden');
    const f = r.files?.[kind];
    if (!f) throw httpError(404, kind === 'xml' ? 'Zu diesem Beleg gibt es keine XRechnung-Datei' : 'Datei fehlt');
    const buf = fs.readFileSync(path.join(DIR, f.name));
    if (sha(buf) !== f.sha256) throw httpError(500, `Datei ${f.name} wurde verändert – Prüfsumme stimmt nicht`);
    return { buf, name: path.basename(f.name), type: kind === 'pdf' ? 'application/pdf' : 'application/xml' };
  }

  /** Vorschau eines Entwurfs als PDF (mit Wasserzeichen-Hinweis im Titel, ohne Nummer) */
  async preview(id) {
    const x = this.draft(id);
    const c = compute(x);
    const rec = { ...x, ...c, number: 'ENTWURF', type: 'rechnung', seller: { ...d.company }, createdAt: now(), intro: x.intro ?? d.settings.intro, outro: x.outro ?? d.settings.outro };
    return pdf.invoicePdf(rec);
  }

  // ---------------- Prüfen

  verify() {
    const problems = [];
    let prev = '';
    const seen = new Set();
    const j = journal();
    j.forEach((r, i) => {
      if (r.broken) { problems.push(`Zeile ${i + 1}: nicht lesbar`); return; }
      if ((r.prevHash || '') !== prev) problems.push(`${r.number}: Verkettung unterbrochen (Beleg davor fehlt oder wurde geändert)`);
      if (recordHash(r) !== r.hash) problems.push(`${r.number}: Inhalt wurde nachträglich verändert`);
      if (seen.has(r.number)) problems.push(`${r.number}: Nummer doppelt`);
      seen.add(r.number);
      for (const f of Object.values(r.files || {})) {
        try {
          if (sha(fs.readFileSync(path.join(DIR, f.name))) !== f.sha256) problems.push(`${r.number}: ${f.name} wurde verändert`);
        } catch { problems.push(`${r.number}: ${f.name} fehlt`); }
      }
      prev = r.hash;
    });
    // Lücken je Nummernkreis
    const bySeries = {};
    for (const r of j) if (r.series) (bySeries[r.series] ||= []).push(r.seq);
    for (const [s, seqs] of Object.entries(bySeries)) {
      seqs.sort((a, b) => a - b);
      for (let k = 1; k < seqs.length; k++) if (seqs[k] !== seqs[k - 1] + 1) problems.push(`Nummernlücke in ${s.split('|')[0]}${s.includes('|') ? ` (${s.split('|')[1]})` : ''}: nach ${seqs[k - 1]} kommt ${seqs[k]}`);
    }
    return { ok: !problems.length, count: j.length, problems, checkedAt: now(), last: j.length ? j[j.length - 1].hash : null };
  }

  // ---------------- Lieferschein

  nextDeliveryNumber() {
    const fmt = d.settings.deliveryFormat;
    const t = today();
    const k = seriesKey(fmt, t);
    d.deliveryCounters[k] = (d.deliveryCounters[k] || 0) + 1;
    db.save();
    return formatNumber(fmt, t, d.deliveryCounters[k]);
  }

  async deliveryNote(order) {
    if (!d.company.name) throw httpError(400, 'Bitte zuerst die Firmendaten eintragen (Verkauf → Firma & Belege)');
    const number = order.deliveryNo || this.nextDeliveryNumber();
    const inv = this.forOrder(order.id).active;
    const buf = await pdf.deliveryNotePdf({ seller: d.company, order, number, invoiceNumber: inv?.number || '' });
    return { buf, number, name: `Lieferschein_${safeName(number)}.pdf` };
  }

  // ---------------- Export

  /** DATEV-Buchungsstapel (EXTF 700) für einen Zeitraum */
  datev({ from, to }) {
    const dv = d.settings.datev;
    const def = ACCOUNTS[dv.skr] || ACCOUNTS['03'];
    const acc = (k) => dv[k] || def[k];
    from = isoDate(from) || `${today().slice(0, 4)}-01-01`;
    to = isoDate(to) || today();
    const recs = journal().filter((r) => !r.broken && r.date >= from && r.date <= to);
    const ymd = (s) => s.replace(/-/g, '');
    const fy = `${from.slice(0, 4)}${dv.fyStart.replace('-', '')}`;
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const stamp = now().replace(/\D/g, '').slice(0, 14) + '000';
    const header = ['"EXTF"', '700', '21', '"Buchungsstapel"', '9', stamp, '', '"PD"', '"PrintDock"', '""', dv.consultant || '1001', dv.client || '1', fy, String(dv.accountLength || 4), ymd(from), ymd(to), '"Rechnungsausgang"', '""', '1', '0', '0', '"EUR"', '', '""', '', '', `"${dv.skr}"`, '', '', '""', '""'].join(';');
    const cols = DATEV_COLS;
    const rows = [];
    for (const r of recs) {
      for (const rate of r.totals.byRate) {
        const konto = r.seller.smallBusiness ? acc('revenueSmall') : rate.rate >= 19 ? acc('revenue19') : rate.rate > 0 ? acc('revenue7') : acc('revenueSmall');
        const row = new Array(cols.length).fill('');
        row[0] = rate.gross.toFixed(2).replace('.', ',');
        row[1] = q(r.type === 'storno' ? 'H' : 'S');
        row[2] = q(r.currency || 'EUR');
        row[6] = dv.debtor || '10000';
        row[7] = konto;
        row[9] = `${r.date.slice(8, 10)}${r.date.slice(5, 7)}`;
        row[10] = q(r.number.slice(0, 36));
        row[11] = q(r.refNumber ? r.refNumber.slice(0, 12) : '');
        row[LEISTUNG] = `${(r.serviceDate || r.date).slice(8, 10)}${(r.serviceDate || r.date).slice(5, 7)}${(r.serviceDate || r.date).slice(0, 4)}`;
        row[13] = q(`${r.type === 'storno' ? 'Storno ' : ''}${r.buyer.company || r.buyer.name || ''}${r.source?.extNumber ? ` ${r.source.channelLabel || ''} ${r.source.extNumber}` : ''}`.replace(/\s+/g, ' ').trim().slice(0, 60));
        rows.push(row.join(';'));
      }
    }
    const csv = [header, cols.join(';'), ...rows].join('\r\n') + '\r\n';
    return { buf: toCp1252(csv), name: `EXTF_Buchungsstapel_${ymd(from)}_${ymd(to)}.csv`, count: rows.length };
  }

  /** Rechnungsausgangsbuch als CSV (UTF-8 mit BOM, Semikolon) */
  ledgerCsv({ from = '', to = '' } = {}) {
    const recs = journal().filter((r) => !r.broken && (!from || r.date >= from) && (!to || r.date <= to)).map((r) => this.recordView(r));
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const n = (v) => Number(v || 0).toFixed(2).replace('.', ',');
    const head = ['Nummer', 'Art', 'Datum', 'Leistungsdatum', 'Kunde', 'Land', 'USt-IdNr. Kunde', 'Netto', 'USt', 'Brutto', 'Währung', 'Steuersätze', 'Bezug', 'Bestellung', 'Status', 'Bezahlt am', 'Datei', 'SHA-256'];
    const lines = recs.map((r) => [q(r.number), q(r.type === 'storno' ? 'Storno' : 'Rechnung'), q(r.date), q(r.serviceDate), q(r.buyer.company || r.buyer.name), q(r.buyer.country), q(r.buyer.vatId), (r.type === 'storno' ? '-' : '') + n(r.totals.net), (r.type === 'storno' ? '-' : '') + n(r.totals.tax), (r.type === 'storno' ? '-' : '') + n(r.totals.gross), q(r.currency), q(r.totals.byRate.map((x) => `${x.rate}%`).join(' ')), q(r.refNumber), q(r.source ? `${r.source.channelLabel || ''} ${r.source.extNumber || ''}`.trim() : ''), q(r.status), q((r.paidAt || '').slice(0, 10)), q(r.files?.pdf?.name), q(r.files?.pdf?.sha256)].join(';'));
    return Buffer.from(`﻿${[head.map(q).join(';'), ...lines].join('\r\n')}\r\n`, 'utf8');
  }

  /** Paket für Steuerberater/Betriebsprüfung: alle Belege, Journal, Rechnungsausgangsbuch, Prüfprotokoll, DATEV */
  exportZip({ from = '', to = '' } = {}) {
    const recs = journal().filter((r) => !r.broken && (!from || r.date >= from) && (!to || r.date <= to));
    const entries = [];
    for (const r of recs) for (const f of Object.values(r.files || {})) {
      try { entries.push({ name: `belege/${f.name}`, buf: fs.readFileSync(path.join(DIR, f.name)) }); } catch { /* fehlt → steht im Prüfprotokoll */ }
    }
    const v = this.verify();
    entries.push({ name: 'rechnungsausgangsbuch.csv', buf: this.ledgerCsv({ from, to }) });
    try { entries.push({ name: 'journal.jsonl', buf: fs.readFileSync(JOURNAL) }); } catch { /* leer */ }
    entries.push({ name: 'pruefprotokoll.txt', buf: Buffer.from(`PrintDock – Prüfung des Belegjournals\nGeprüft: ${v.checkedAt}\nBelege gesamt: ${v.count}\nErgebnis: ${v.ok ? 'in Ordnung – Hash-Kette vollständig, keine Datei verändert, keine Nummernlücke' : `PROBLEME:\n- ${v.problems.join('\n- ')}`}\nLetzter Hash: ${v.last || '–'}\n`, 'utf8') });
    if (recs.length) { const dv = this.datev({ from: from || recs[0].date, to: to || recs[recs.length - 1].date }); entries.push({ name: dv.name, buf: dv.buf }); }
    entries.push({ name: 'verfahrensdokumentation.md', buf: Buffer.from(this.procedureDoc(), 'utf8') });
    return { buf: zipStore(entries), name: `PrintDock_Belege_${from || 'alle'}_${to || today()}.zip`.replace(/-/g, '') };
  }

  /** Vorlage für die Verfahrensdokumentation (vom Unternehmer zu prüfen und zu ergänzen) */
  procedureDoc() {
    const c = d.company;
    const s = d.settings;
    return `# Verfahrensdokumentation – Rechnungsstellung mit PrintDock

> Vorlage, automatisch erzeugt am ${pdf.dde(today())}. Bitte prüfen, ergänzen und mit deinem Steuerberater abstimmen.

## 1. Allgemeines
- Unternehmen: ${c.name || '…'}${c.owner ? ` (Inhaber: ${c.owner})` : ''}
- Anschrift: ${[c.street, `${c.zip} ${c.city}`].filter(Boolean).join(', ') || '…'}
- Steuernummer / USt-IdNr.: ${[c.taxNo, c.vatId].filter(Boolean).join(' / ') || '…'}
- Besteuerung: ${c.smallBusiness ? 'Kleinunternehmer nach § 19 UStG (kein Ausweis von Umsatzsteuer)' : `Regelbesteuerung, Standardsteuersatz ${s.taxRate} %`}
- Eingesetzte Software: PrintDock (selbst betrieben), Bereich „Verkauf → Rechnungen“
- Speicherort der Daten: Datenordner von PrintDock, Unterordner \`belege/\`; Datensicherung über die Sicherungsfunktion von PrintDock (Einstellungen → System)

## 2. Ablauf der Rechnungsstellung
1. Bestellungen kommen aus den Verkaufskanälen (z. B. Etsy) automatisch in PrintDock an oder Rechnungen werden von Hand angelegt.
2. Eine Rechnung entsteht zunächst als **Entwurf** (änderbar, ohne Rechnungsnummer).
3. Mit **Festschreiben** vergibt PrintDock die nächste fortlaufende Nummer (Format \`${s.numberFormat}\`), erzeugt das PDF (PDF/A-3 mit eingebetteter E-Rechnung im Format Factur-X/ZUGFeRD EN 16931) und trägt den Beleg in das Belegjournal ein.${s.autoInvoice === 'ship' ? '\n   Für Bestellungen aus Verkaufskanälen geschieht das automatisch beim Versand.' : ''}
4. Festgeschriebene Rechnungen können in PrintDock **nicht geändert oder gelöscht** werden. Korrekturen erfolgen ausschließlich durch eine **Stornorechnung** (eigene Nummer, Bezug auf die Originalrechnung) und ggf. eine neue Rechnung.
5. Der Zahlungseingang wird getrennt vom Beleg vermerkt (bei Marktplatz-Bestellungen: bezahlt über den Marktplatz).

## 3. Unveränderbarkeit und Nachvollziehbarkeit
- Jeder Beleg wird als eigene Zeile in \`belege/journal.jsonl\` angehängt (nur Anhängen, kein Überschreiben).
- Jede Zeile enthält den SHA-256-Hash des vorherigen Belegs und einen eigenen Hash über den gesamten Inhalt (Hash-Kette). Zusätzlich sind die Prüfsummen der PDF- und XML-Dateien enthalten.
- Die Prüfung (Rechnungen → „Prüfen“) erkennt geänderte Belege, geänderte oder fehlende Dateien, unterbrochene Verkettung und Nummernlücken.
- Belegdateien werden schreibgeschützt abgelegt und nicht überschrieben.
- Schreibende Aktionen werden mit Benutzer und Zeit im Protokoll von PrintDock festgehalten.

## 4. Aufbewahrung
- Rechnungen werden mindestens 8 Jahre aufbewahrt (§ 14b UStG, § 147 AO); PrintDock löscht festgeschriebene Belege nicht.
- Regelmäßige Datensicherung des gesamten Datenordners (inkl. \`belege/\`) an einen zweiten Ort: ${'…'}
- Export für Steuerberater/Prüfung: Rechnungen → „Export“ (alle PDFs, XML, Rechnungsausgangsbuch, Journal, Prüfprotokoll, DATEV-Buchungsstapel).

## 5. Zuständigkeiten und Zugriffe
- Verantwortlich: ${c.owner || c.name || '…'}
- Zugriff auf PrintDock: ${'…'} (Anmeldung unter Einstellungen → System → Zugriff)

## 6. Änderungen an dieser Dokumentation
| Datum | Änderung | Wer |
|---|---|---|
| ${pdf.dde(today())} | Erstellt | |
`;
  }

  // ---------------- Automatik

  /** Für den Versand: Rechnung festschreiben, wenn so eingestellt und noch keine da ist */
  async onShipped(order, customer = null) {
    if (d.settings.autoInvoice !== 'ship') return null;
    const st = this.forOrder(order.id);
    if (st.active) return st.active;
    let draft = d.drafts.find((x) => x.source?.salesOrderId === order.id);
    if (!draft) draft = this.draftFromOrder({ ...order, shippedAt: now() }, { customer });
    if (draft.warnings?.length) return null; // erst prüfen lassen
    draft.serviceDate = today();
    try { return await this.finalize(draft.id, { who: 'automatisch' }); } catch (err) { draft.warnings = [...(draft.warnings || []), `Automatisch festschreiben ging nicht: ${err.message}`]; this.save(); return null; }
  }

  onImported(order, customer = null) {
    if (d.settings.autoInvoice !== 'draft') return null;
    try { return this.draftFromOrder(order, { customer }); } catch { return null; }
  }

  company() {
    return d.company;
  }
}

// ------------------------------------------------------------------ Hilfen

// Spalten des DATEV-Buchungsstapels (Formatversion 9, 120 Felder – wie in der DATEV-Formatbeschreibung)
const DATEV_COLS = [
  'Umsatz (ohne Soll/Haben-Kz)', 'Soll/Haben-Kennzeichen', 'WKZ Umsatz', 'Kurs', 'Basis-Umsatz', 'WKZ Basis-Umsatz',
  'Konto', 'Gegenkonto (ohne BU-Schlüssel)', 'BU-Schlüssel', 'Belegdatum', 'Belegfeld 1', 'Belegfeld 2',
  'Skonto', 'Buchungstext', 'Postensperre', 'Diverse Adressnummer', 'Geschäftspartnerbank', 'Sachverhalt',
  'Zinssperre', 'Beleglink', 'Beleginfo - Art 1', 'Beleginfo - Inhalt 1', 'Beleginfo - Art 2', 'Beleginfo - Inhalt 2',
  'Beleginfo - Art 3', 'Beleginfo - Inhalt 3', 'Beleginfo - Art 4', 'Beleginfo - Inhalt 4', 'Beleginfo - Art 5', 'Beleginfo - Inhalt 5',
  'Beleginfo - Art 6', 'Beleginfo - Inhalt 6', 'Beleginfo - Art 7', 'Beleginfo - Inhalt 7', 'Beleginfo - Art 8', 'Beleginfo - Inhalt 8',
  'KOST1 - Kostenstelle', 'KOST2 - Kostenstelle', 'KOST-Menge', 'EU-Mitgliedstaat u. USt-IdNr.', 'EU-Steuersatz', 'Abw. Versteuerungsart',
  'Sachverhalt L+L', 'Funktionsergänzung L+L', 'BU 49 Hauptfunktionstyp', 'BU 49 Hauptfunktionsnummer', 'BU 49 Funktionsergänzung', 'Zusatzinformation - Art 1',
  'Zusatzinformation - Inhalt 1', 'Zusatzinformation - Art 2', 'Zusatzinformation - Inhalt 2', 'Zusatzinformation - Art 3', 'Zusatzinformation - Inhalt 3', 'Zusatzinformation - Art 4',
  'Zusatzinformation - Inhalt 4', 'Zusatzinformation - Art 5', 'Zusatzinformation - Inhalt 5', 'Zusatzinformation - Art 6', 'Zusatzinformation - Inhalt 6', 'Zusatzinformation - Art 7',
  'Zusatzinformation - Inhalt 7', 'Zusatzinformation - Art 8', 'Zusatzinformation - Inhalt 8', 'Zusatzinformation - Art 9', 'Zusatzinformation - Inhalt 9', 'Zusatzinformation - Art 10',
  'Zusatzinformation - Inhalt 10', 'Zusatzinformation - Art 11', 'Zusatzinformation - Inhalt 11', 'Zusatzinformation - Art 12', 'Zusatzinformation - Inhalt 12', 'Zusatzinformation - Art 13',
  'Zusatzinformation - Inhalt 13', 'Zusatzinformation - Art 14', 'Zusatzinformation - Inhalt 14', 'Zusatzinformation - Art 15', 'Zusatzinformation - Inhalt 15', 'Zusatzinformation - Art 16',
  'Zusatzinformation - Inhalt 16', 'Zusatzinformation - Art 17', 'Zusatzinformation - Inhalt 17', 'Zusatzinformation - Art 18', 'Zusatzinformation - Inhalt 18', 'Zusatzinformation - Art 19',
  'Zusatzinformation - Inhalt 19', 'Zusatzinformation - Art 20', 'Zusatzinformation - Inhalt 20', 'Stück', 'Gewicht', 'Zahlweise',
  'Forderungsart', 'Veranlagungsjahr', 'Zugeordnete Fälligkeit', 'Skontotyp', 'Auftragsnummer', 'Buchungstyp',
  'USt-Schlüssel (Anzahlungen)', 'EU-Mitgliedstaat (Anzahlungen)', 'Sachverhalt L+L (Anzahlungen)', 'EU-Steuersatz (Anzahlungen)', 'Erlöskonto (Anzahlungen)', 'Herkunft-Kz',
  'Leerfeld', 'KOST-Datum', 'SEPA-Mandatsreferenz', 'Skontosperre', 'Gesellschaftername', 'Beteiligtennummer',
  'Identifikationsnummer', 'Zeichnernummer', 'Postensperre bis', 'Bezeichnung SoBil-Sachverhalt', 'Kennzeichen SoBil-Buchung', 'Festschreibung',
  'Leistungsdatum', 'Datum Zuord. Steuerperiode', 'Fälligkeit', 'Generalumkehr (GU)', 'Steuersatz', 'Land',
];

const LEISTUNG = DATEV_COLS.indexOf('Leistungsdatum');
const CP1252 = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
function toCp1252(s) {
  const out = Buffer.alloc(s.length);
  let i = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    out[i++] = CP1252[ch] ?? (c < 0x80 || (c >= 0xa0 && c <= 0xff) ? c : 0x3f);
  }
  return out.subarray(0, i);
}

const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (buf) => { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };

/** Kleine ZIP-Datei (ohne Kompression) im Speicher */
function zipStore(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const crc = crc32(e.buf);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(e.buf.length, 18); local.writeUInt32LE(e.buf.length, 22); local.writeUInt16LE(name.length, 26);
    parts.push(local, name, e.buf);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(e.buf.length, 20); cd.writeUInt32LE(e.buf.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + e.buf.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, end]);
}

module.exports = { Invoices, compute, formatNumber, DATEV_COLS, toCp1252 };

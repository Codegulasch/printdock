// Kunden: entstehen automatisch aus Bestellungen (gleiche E-Mail bzw. gleicher Name + PLZ = gleicher Kunde)
// und lassen sich ergänzen (Firma, USt-IdNr. für Rechnungen an Firmen, Notiz).

const crypto = require('crypto');
const { store } = require('./store');

const db = store('kunden.json', {});
const d = db.data;
d.list ??= [];
d.counter ??= 0;

const httpError = (status, message) => Object.assign(new Error(message), { status });
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
const FIELDS = ['name', 'company', 'email', 'phone', 'street', 'street2', 'zip', 'city', 'state', 'country', 'vatId', 'note'];

class Customers {
  constructor(ctx = {}) {
    this.ctx = ctx;
  }

  save() {
    db.save();
    this.ctx.broadcast?.('sales', null);
  }

  find(buyer = {}) {
    const email = String(buyer.email || '').trim().toLowerCase();
    if (email) {
      const c = d.list.find((x) => String(x.email || '').toLowerCase() === email);
      if (c) return c;
    }
    const key = `${norm(buyer.name)}|${norm(buyer.zip)}`;
    if (key === '|') return null;
    return d.list.find((x) => `${norm(x.name)}|${norm(x.zip)}` === key) || null;
  }

  /** Kunde zur Bestellung finden oder anlegen; Adresse wird aktualisiert, eigene Angaben bleiben */
  fromBuyer(buyer = {}) {
    if (!buyer.name && !buyer.email) return null;
    let c = this.find(buyer);
    if (!c) {
      d.counter += 1;
      c = { id: crypto.randomUUID(), nr: `K-${String(d.counter).padStart(5, '0')}`, createdAt: new Date().toISOString(), company: '', vatId: '', note: '', phone: '' };
      d.list.push(c);
    }
    for (const k of ['name', 'email', 'street', 'street2', 'zip', 'city', 'state', 'country']) if (buyer[k]) c[k] = str(buyer[k], 200);
    c.updatedAt = new Date().toISOString();
    db.save();
    return c;
  }

  get(id) {
    const c = d.list.find((x) => x.id === id);
    if (!c) throw httpError(404, 'Kunde nicht gefunden');
    return c;
  }

  list() {
    return d.list;
  }

  saveCustomer(id, body = {}) {
    let c;
    if (id) c = this.get(id);
    else {
      if (!str(body.name, 200) && !str(body.company, 200)) throw httpError(400, 'Bitte einen Namen eingeben');
      d.counter += 1;
      c = { id: crypto.randomUUID(), nr: `K-${String(d.counter).padStart(5, '0')}`, createdAt: new Date().toISOString() };
      d.list.push(c);
    }
    for (const k of FIELDS) if (body[k] !== undefined) c[k] = k === 'country' ? str(body[k], 2).toUpperCase() : k === 'note' ? str(body[k], 2000) : str(body[k], 200);
    if (c.vatId) c.vatId = c.vatId.replace(/\s+/g, '').toUpperCase();
    c.updatedAt = new Date().toISOString();
    this.save();
    return c;
  }

  remove(id) {
    this.get(id);
    d.list = d.list.filter((x) => x.id !== id);
    this.save();
  }
}

module.exports = { Customers };

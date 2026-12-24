// Lager: fertige Stück mit Mindestbestand und Bewegungen – je Artikel-Variante ("a:<Artikel>/<Variante>")
//   bzw. (ältere Zuordnungen) je Teil oder Datei.
//   - „Aus dem Lager“ bei einer Bestellung bucht die Teile ab (Rücknahme bucht zurück)
//   - „Für Lager drucken“ legt einen Auftrag an; jedes fertige Stück wird gutgeschrieben
//   - Bestand kann von Hand korrigiert werden (Inventur)

const { store } = require('./store');

const db = store('lager.json', {});
const d = db.data;
d.items ??= {}; // ref -> { qty, min, updatedAt }
d.moves ??= []; // { at, ref, delta, qty, reason, orderId }
d.restock ??= {}; // PrintDock-Auftrag -> { ref, qty, credited, at }

const httpError = (status, message) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();

class Stock {
  /** ctx: { resolveRef(ref) → { name } | null, production, broadcast, onChange(refs) } */
  constructor(ctx) {
    this.ctx = ctx;
  }

  save(changed = []) {
    if (d.moves.length > 5000) d.moves.splice(0, d.moves.length - 5000);
    db.save();
    this.ctx.broadcast?.('sales', null);
    if (changed.length) this.ctx.onChange?.(changed);
  }

  qty(ref) {
    return d.items[ref]?.qty || 0;
  }

  item(ref) {
    d.items[ref] ??= { qty: 0, min: 0, updatedAt: now() };
    return d.items[ref];
  }

  itemOf(ref) {
    return d.items[ref] || null;
  }

  /** Stück, die gerade für das Lager gedruckt werden */
  incoming(ref) {
    return this.restockView().filter((p) => p.ref === ref && !p.done).reduce((a, p) => a + p.open, 0);
  }

  setMin(ref, min) {
    const n = Math.max(0, Math.round(Number(min) || 0));
    if ((d.items[ref]?.min || 0) === n) return;
    this.item(ref).min = n;
    db.save();
  }

  /** Bestand aus einem anderen System übernehmen (nur, wenn hier noch nichts steht) */
  importQty(ref, qty, min = 0) {
    if (d.items[ref]) return;
    this.item(ref).min = Math.max(0, Math.round(Number(min) || 0));
    if (qty > 0) this.move(ref, Math.round(qty), 'Übernommen aus dem Portal-Shop');
    db.save();
  }

  /** Bestand unter neuem Schlüssel führen (Umstellung auf Artikel) */
  rekey(from, to) {
    if (!d.items[from] || d.items[to]) return;
    d.items[to] = d.items[from];
    delete d.items[from];
    for (const m of d.moves) if (m.ref === from) m.ref = to;
    for (const r of Object.values(d.restock)) if (r.ref === from) r.ref = to;
    db.save();
  }

  move(ref, delta, reason, orderId = null) {
    if (!delta) return;
    const it = this.item(ref);
    it.qty = Math.round((it.qty + delta) * 1000) / 1000;
    it.updatedAt = now();
    d.moves.push({ at: now(), ref, delta, qty: it.qty, reason: String(reason || '').slice(0, 120), orderId });
  }

  list() {
    const prod = this.restockView();
    return Object.entries(d.items).map(([ref, it]) => {
      const t = this.ctx.resolveRef(ref);
      return { ref, name: t?.name || '(gelöscht)', exists: Boolean(t), qty: it.qty, min: it.min || 0, low: (it.min || 0) > 0 && it.qty <= it.min, updatedAt: it.updatedAt, incoming: prod.filter((p) => p.ref === ref && !p.done).reduce((a, p) => a + p.open, 0) };
    }).sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name));
  }

  moves(ref = null, limit = 200) {
    return d.moves.filter((m) => !ref || m.ref === ref).slice(-limit).reverse().map((m) => ({ ...m, name: this.ctx.resolveRef(m.ref)?.name || m.ref }));
  }

  /** Bestand setzen (Inventur) oder um delta ändern, Mindestbestand setzen */
  adjust({ ref, set, delta, min, reason = '' } = {}) {
    if (!this.ctx.resolveRef(ref)) throw httpError(400, 'Teil oder Datei gibt es nicht');
    const it = this.item(ref);
    if (set !== undefined && set !== null && set !== '') this.move(ref, Math.round(Number(set) || 0) - it.qty, reason || 'Inventur');
    else if (delta) this.move(ref, Math.round(Number(delta) || 0), reason || 'Korrektur');
    if (min !== undefined && min !== null && min !== '') it.min = Math.max(0, Math.round(Number(min) || 0));
    this.save([ref]);
    return this.list();
  }

  remove(ref) {
    delete d.items[ref];
    this.save([ref]);
    return this.list();
  }

  /** Reicht der Bestand für n Stück eines Artikels (Teile-Liste aus der Zuordnung)? */
  enough(parts, n = 1) {
    return parts.every((p) => this.qty(p.ref) >= p.qty * n);
  }

  /** Wie viele Artikel lassen sich aus dem Bestand bilden? */
  available(parts) {
    if (!parts?.length) return 0;
    return Math.max(0, Math.min(...parts.map((p) => Math.floor(this.qty(p.ref) / Math.max(1, p.qty)))));
  }

  consume(list, orderId, label) {
    const refs = [];
    for (const { ref, qty } of list) { this.move(ref, -qty, `Abgang ${label}`, orderId); refs.push(ref); }
    this.save(refs);
  }

  giveBack(orderId, label) {
    const refs = [];
    const out = {};
    for (const m of d.moves) if (m.orderId === orderId) out[m.ref] = (out[m.ref] || 0) + m.delta;
    for (const [ref, delta] of Object.entries(out)) if (delta < 0) { this.move(ref, -delta, `Zurück ${label}`, orderId); refs.push(ref); }
    this.save(refs);
  }

  // ---------------- Für Lager drucken

  restock({ ref, qty, perPlate = 1, plan = true }) {
    const t = this.ctx.resolveRef(ref);
    if (!t) throw httpError(400, 'Artikel, Teil oder Datei gibt es nicht');
    const n = Math.max(1, Math.min(9999, Math.round(Number(qty) || 1)));
    let positions;
    let units = null;
    if (t.parts) {
      // Artikel-Variante: alle Teile, aus denen ein Stück besteht
      if (!t.parts.length) throw httpError(400, 'Für diese Variante ist noch nicht hinterlegt, was gedruckt wird (Artikel bearbeiten → Varianten)');
      if (t.parts.some((p) => !p.target || p.target.scadId)) throw httpError(400, t.parts.some((p) => p.target?.scadId) ? 'Personalisierte Teile lassen sich nicht auf Vorrat drucken' : 'Ein Teil der Variante gibt es nicht mehr – bitte im Artikel neu wählen');
      positions = t.parts.map((p) => ({ ...(p.target.partId ? { partId: p.target.partId } : { fileId: p.target.fileId }), qty: n * p.qty, perPlate: p.perPlate || 1, note: t.color || '' }));
      units = t.parts.map((p) => p.qty);
    } else {
      positions = [{ ...(t.partId ? { partId: t.partId } : { fileId: t.fileId }), qty: n, perPlate: Math.max(1, Math.round(Number(perPlate) || 1)) }];
    }
    const view = this.ctx.production.saveOrder({
      title: `Lager: ${t.name}`.slice(0, 120),
      customer: 'Lager',
      notes: 'Nachdruck fürs Lager (Verkauf). Jedes fertige Stück wird dem Bestand gutgeschrieben.',
      prio: 3,
      positions,
    });
    d.restock[view.id] = { ref, qty: n, credited: 0, at: now(), ...(units ? { units } : {}) };
    let planned = '';
    if (plan) {
      try { this.ctx.production.planOrder(view.id); planned = ' und eingeplant'; } catch (err) { planned = ` – einplanen ging nicht: ${err.message}`; }
    }
    this.save();
    return { message: `Lager-Auftrag ${view.nr} über ${n} Stück angelegt${planned}.`, order: { id: view.id, nr: view.nr } };
  }

  restockView() {
    let orders = [];
    try { orders = this.ctx.production.orders(); } catch { orders = []; }
    return Object.entries(d.restock).map(([id, r]) => {
      const o = orders.find((x) => x.id === id);
      return { id, nr: o?.nr || '', ref: r.ref, qty: r.qty, credited: r.credited, open: o ? Math.max(0, r.qty - r.credited) : 0, done: !o || r.credited >= r.qty || o.closed };
    });
  }

  /** Fertig gedruckte Stück aus Lager-Aufträgen gutschreiben (läuft bei jeder Änderung der Produktion) */
  credit() {
    let orders;
    try { orders = this.ctx.production.orders(); } catch { return; }
    const changed = [];
    for (const [id, r] of Object.entries(d.restock)) {
      const o = orders.find((x) => x.id === id);
      if (!o) { if (Date.now() - Date.parse(r.at) > 30 * 864e5) delete d.restock[id]; continue; }
      // Artikel aus mehreren Teilen: ein Stück ist fertig, wenn alle seine Teile gedruckt sind
      const done = r.units && o.positions?.length === r.units.length
        ? Math.min(r.qty, ...o.positions.map((p, i) => Math.floor((p.done || 0) / Math.max(1, r.units[i]))))
        : Math.min(r.qty, o.done || 0);
      if (done > r.credited) {
        this.move(r.ref, done - r.credited, `Gedruckt (${o.nr})`);
        r.credited = done;
        changed.push(r.ref);
      }
      if (r.credited >= r.qty && Date.now() - Date.parse(r.at) > 7 * 864e5) delete d.restock[id];
    }
    if (changed.length) this.save(changed);
  }
}

module.exports = { Stock };

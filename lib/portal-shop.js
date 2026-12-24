// Shop des Druckportals (ab Portal 1.7): fertige Teile mit Varianten und Bestand, Bestellungen, Versand und PayPal.
//  - PrintDock verwaltet Artikel, Bilder, Versandstaffel und Zahlung über die Schnittstelle des Portals
//  - neue bezahlte Bestellungen → Benachrichtigung und Hinweis auf „Heute“
//  - „Nachdrucken“ legt einen Lager-Auftrag an; jedes fertige Stück zählt den Bestand im Portal hoch

const LOW_EVERY = 5 * 60_000;

function methods({ db, d, httpError, files, parts, SHOP_LABEL }) {
  /** Druckdatei einer Variante: "f:<Datei-ID>" oder "p:<Teil-ID>" */
  const fileRef = (ref) => {
    const m = String(ref || '').match(/^([fp]):(.+)$/);
    if (!m) return null;
    if (m[1] === 'p') { const p = parts.get(m[2]); return p ? { partId: p.id, name: p.name } : null; }
    const f = files.get(m[2]);
    return f ? { fileId: f.id, name: f.name } : null;
  };
  const lowOf = (items) => {
    const out = [];
    for (const it of items || []) {
      if (!it.visible) continue;
      for (const v of it.variants || []) if (v.stock <= v.min_stock) out.push({ itemId: it.id, variantId: v.id, name: it.name, variant: v.name, stock: v.stock, min: v.min_stock, file: Boolean(v.file) });
    }
    return out;
  };

  return {
    /** Zahlen für Menü, Übersicht und „Heute“ */
    shopCounts() {
      const o = this.shop.orders;
      return {
        supported: this.shop.supported,
        unseen: this.shop.unseen || 0,
        versenden: o.filter((x) => x.status === 'bezahlt').length,
        offen: o.filter((x) => x.status === 'offen').length,
        neu: o.filter((x) => x.unseen).map((x) => ({ id: x.id, number: x.number, name: x.customer?.name || '', status: x.status, total: x.total })).slice(0, 20),
        low: this.shop.low || [],
        at: this.shop.at,
      };
    },

    /** Offene Bestellungen holen, Neues melden; ab und zu auch den Bestand (für „knapp“) */
    async refreshShop(withItems = false) {
      if (!this.on || this.shop.supported === false) return this.shopCounts();
      let r;
      try {
        r = await this.call('shop_orders', { query: { status: 'offen,bezahlt', limit: '100' } });
      } catch (err) {
        if (/Unbekannte Route/.test(err.message)) { this.shop.supported = false; return this.shopCounts(); }
        throw err;
      }
      this.shop.supported = true;
      const before = JSON.stringify(this.shopCounts());
      this.shop.orders = r.orders || [];
      this.shop.unseen = r.unseen ?? this.shop.orders.filter((x) => x.unseen).length;
      this.shop.at = new Date().toISOString();
      // neue Bestellungen (bezahlt bzw. Überweisung offen), die PrintDock noch nicht gemeldet hat
      const relevant = this.shop.orders.filter((o) => o.status === 'bezahlt' || (o.status === 'offen' && o.pay_method === 'ueberweisung'));
      if (!d.shopKnown) {
        d.shopKnown = Object.fromEntries(relevant.map((o) => [o.id, o.status]));
        db.save();
      } else {
        const fresh = relevant.filter((o) => d.shopKnown[o.id] !== o.status && !(d.shopKnown[o.id] === 'bezahlt'));
        if (fresh.length) {
          for (const o of fresh) d.shopKnown[o.id] = o.status;
          const ids = new Set(this.shop.orders.map((o) => String(o.id)));
          for (const k of Object.keys(d.shopKnown)) if (!ids.has(k)) delete d.shopKnown[k];
          db.save();
          // läuft der Shop als Verkaufskanal, meldet der Verkauf neue Bestellungen (sonst doppelt)
          if (d.notifyShop && !this.ctx.salesShop?.()) this.ctx.notifyShop?.(fresh);
          this.ctx.shopEvents?.(fresh.map((o) => ({ id: o.id, number: o.number, name: o.customer?.name || '', status: o.status, total: o.total })));
        }
      }
      if (withItems || !this.shop.lowAt || Date.now() - this.shop.lowAt > LOW_EVERY) {
        const s = await this.call('shop').catch(() => null);
        if (s) { this.shop.low = lowOf(s.items); this.shop.lowAt = Date.now(); }
      }
      if (before !== JSON.stringify(this.shopCounts())) this.ctx.changed?.();
      return this.shopCounts();
    },

    /** Lager-Aufträge je Variante: noch offene Stück */
    lagerOpen() {
      const out = {};
      const orders = this.ctx.production.orders();
      for (const [pdId, m] of Object.entries(d.lager)) {
        const v = orders.find((o) => o.id === pdId);
        if (!v) continue;
        out[m.variantId] = (out[m.variantId] || []).concat({ pdId, nr: v.nr, qty: v.qty, done: v.done, open: Math.max(0, v.qty - v.done) });
      }
      return out;
    },

    /** Alles für die Shop-Ansichten: Artikel, Einstellungen, Zahlen, Druckdateien zur Auswahl */
    async shopData() {
      this.needOn();
      const r = await this.call('shop');
      this.shop.supported = true;
      this.shop.low = lowOf(r.items);
      this.shop.lowAt = Date.now();
      const lager = this.lagerOpen();
      for (const it of r.items || []) for (const v of it.variants || []) {
        v.lager = lager[v.id] || [];
        const ref = fileRef(v.file);
        v.fileName = ref?.name || null;
        v.fileMissing = Boolean(v.file && !ref);
        // Kosten je Druck aus der geslicten Datei (bei einem Teil: die druckbare Fassung)
        const f = ref?.fileId ? files.get(ref.fileId) : ref?.partId ? (parts.variants(ref.partId) || []).find((x) => x.printable) || (parts.variants(ref.partId) || [])[0] : null;
        try { v.cost = f && this.ctx.costs ? this.ctx.costs.forFile(f) : null; } catch { v.cost = null; }
      }
      const fileList = files.list().filter((f) => /^(gcode|3mf|bgcode)$/i.test(f.ext || '') || /\.(gcode|3mf)$/i.test(f.name)).slice(0, 500).map((f) => ({ ref: `f:${f.id}`, name: f.name }));
      const partList = parts.list().map((p) => ({ ref: `p:${p.id}`, name: p.name }));
      return { ...r, counts: this.shopCounts(), files: fileList, parts: partList };
    },

    async shopItemSave(body = {}) {
      this.needOn();
      const r = await this.call('shop_item', { method: 'POST', json: body });
      this.shop.lowAt = 0;
      return { message: r.message, item: r.item, ...(await this.shopData()) };
    },

    async shopItemDelete(id) {
      this.needOn();
      const r = await this.call('shop_item_delete', { method: 'POST', json: { id: Number(id) } });
      return { message: r.message, ...(await this.shopData()) };
    },

    async shopStock(variantId, { delta, set } = {}) {
      this.needOn();
      const json = { variant_id: Number(variantId) };
      if (set !== undefined && set !== null && set !== '') json.set = Math.max(0, Math.round(Number(set) || 0));
      else json.delta = Math.round(Number(delta) || 0);
      const r = await this.call('shop_stock', { method: 'POST', json });
      this.shop.lowAt = 0;
      return { stock: r.stock };
    },

    async shopImage(buf) {
      this.needOn();
      if (!buf?.length) throw httpError(400, 'Kein Bild erhalten');
      return this.call('shop_image', { method: 'POST', raw: buf, timeout: 60_000 });
    },

    async shopOrders(status = '') {
      this.needOn();
      const r = await this.call('shop_orders', { query: status ? { status } : {} });
      return { orders: r.orders || [], unseen: r.unseen || 0, labels: SHOP_LABEL };
    },

    async shopOrderStatus(id, body = {}) {
      this.needOn();
      const r = await this.call('shop_order_status', { method: 'POST', json: { id: Number(id), status: body.status, tracking: body.tracking || '', notify: body.notify !== false } });
      if (r.order) d.shopKnown = { ...(d.shopKnown || {}), [r.order.id]: r.order.status };
      db.save();
      await this.refreshShop().catch(() => {});
      return { message: r.message, order: r.order };
    },

    async shopSeen(id = null) {
      this.needOn();
      const r = await this.call('shop_seen', { method: 'POST', json: id ? { id: Number(id) } : { all: true } });
      this.shop.unseen = r.unseen || 0;
      for (const o of this.shop.orders) if (!id || o.id === Number(id)) o.unseen = false;
      this.ctx.changed?.();
      return this.shopCounts();
    },

    async shopPaypalTest() {
      this.needOn();
      return this.call('shop_paypal_test', { method: 'POST' });
    },

    /** „Nachdrucken“: Lager-Auftrag mit der Druckdatei der Variante anlegen */
    async shopRestock({ variantId, qty, perPlate, plan = true } = {}) {
      this.needOn();
      const s = await this.call('shop');
      let item = null;
      let variant = null;
      for (const it of s.items || []) for (const v of it.variants || []) if (v.id === Number(variantId)) { item = it; variant = v; }
      if (!variant) throw httpError(404, 'Variante nicht gefunden');
      const ref = fileRef(variant.file);
      if (!ref) throw httpError(400, variant.file ? 'Die hinterlegte Druckdatei gibt es in PrintDock nicht mehr – bitte im Artikel neu wählen.' : 'Für diese Variante ist noch keine Druckdatei hinterlegt (Artikel bearbeiten → Varianten).');
      const n = Math.max(1, Math.min(9999, Math.round(Number(qty) || 1)));
      const view = this.ctx.production.saveOrder({
        title: `Lager: ${item.name}${variant.name && variant.name !== 'Standard' ? ` (${variant.name})` : ''}`.slice(0, 120),
        customer: 'Shop-Lager',
        notes: `Nachdruck für den Shop im Druckportal.\nJedes fertige Stück zählt den Bestand von ${item.name} · ${variant.name} automatisch hoch.`,
        prio: 3,
        positions: [{ ...(ref.partId ? { partId: ref.partId } : { fileId: ref.fileId }), qty: n, perPlate: Math.max(1, Math.round(Number(perPlate) || 1)), note: variant.name }],
      });
      d.lager[view.id] = { variantId: variant.id, itemId: item.id, name: `${item.name} · ${variant.name}`, credited: 0, at: new Date().toISOString() };
      db.save();
      let planned = '';
      if (plan) {
        try { this.ctx.production.planOrder(view.id); planned = ' und eingeplant'; } catch (err) { planned = ` – einplanen ging nicht: ${err.message}`; }
      }
      return { message: `Lager-Auftrag ${view.nr || ''} über ${n} Stück angelegt${planned}.`.replace('  ', ' '), order: { id: view.id, nr: view.nr } };
    },

    /** Fertige Stück aus Lager-Aufträgen dem Bestand im Portal gutschreiben */
    async creditLager() {
      if (!this.on) return;
      // ab Portal 1.8 kommt der Shop-Bestand aus dem Lager in PrintDock – alte Lager-Aufträge nicht mehr ans Portal zählen
      if (this.shopArticles()) { if (Object.keys(d.lager).length) { d.lager = {}; db.save(); } return; }
      const orders = this.ctx.production.orders();
      for (const [pdId, m] of Object.entries(d.lager)) {
        const v = orders.find((o) => o.id === pdId);
        if (!v) { delete d.lager[pdId]; db.save(); continue; }
        const done = Math.max(0, Number(v.done) || 0);
        const delta = done - (m.credited || 0);
        if (delta > 0) {
          await this.call('shop_stock', { method: 'POST', json: { variant_id: m.variantId, delta } });
          m.credited = done;
          this.shop.lowAt = 0;
          db.save();
        }
        if ((v.closed || v.archived || (v.qty && done >= v.qty)) && m.credited >= done) { delete d.lager[pdId]; db.save(); }
      }
    },
  };
}

module.exports = { methods };

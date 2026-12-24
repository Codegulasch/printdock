// Verkauf: Bestellungen aus Verkaufskanälen (Etsy, später eBay, Shopify …) in einem Eingang.
//
// Ablauf:  Kanal (abschaltbar) ──Abruf──▶ Bestellung (neu) ──Regeln──▶ Kunde zuordnen
//            └─ Artikel zuordnen: Kanal-Artikel ↔ Teil/Datei (auch Sets: mehrere Teile je Artikel)
//                 └─ aus dem Lager  ODER  PrintDock-Auftrag anlegen (automatisch oder per Klick), auf Wunsch eingeplant
//                      └─ versandbereit → DHL-Etikett / Sendungsnummer → Versand an den Kanal melden → Rechnung
//
// Status einer Bestellung wird immer neu berechnet (nicht gespeichert):
//   storniert · versendet · versandbereit · produktion · angehalten · zuordnen · neu

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { store, DATA_DIR } = require('./store');
const channels = require('./channels');
const files = require('./files');
const parts = require('./parts');
const dhl = require('./carriers/dhl');
const { Customers } = require('./customers');
const { Stock } = require('./stock');
const { Boxes } = require('./boxes');
const { Articles, stockKey } = require('./articles');

const SCAD_SOURCES = ['personalization', 'variant', 'firstName', 'name', 'number'];
const SCAD_BUSY = new Set(); // Bestellungen, deren Teile gerade gerechnet werden (nur im Speicher)

const LABEL_DIR = path.join(DATA_DIR, 'etiketten');
const db = store('sales.json', {});
const d = db.data;
d.channels ??= {}; // id -> { enabled, config, options, auth, state }
d.orders ??= []; // Bestellungen aller Kanäle
d.map ??= {}; // "<kanal>|<artikel>" -> { parts: [{ ref, qty, perPlate }], title, variant, listingId, stockMode, fixedQty, at }
d.rules ??= []; // Automatik-Regeln
d.dhl = { enabled: false, sandbox: true, apiKey: '', user: '', password: '', ekp: '', participation: '01', product: 'V01PAK', weightG: 500, printFormat: '', notifyBuyer: false, ...(d.dhl || {}) };

const MASK = '••••••';
const OPEN = new Set(['neu', 'zuordnen', 'angehalten', 'produktion', 'versandbereit']);
const TICK = 60_000;
const KEEP = 5000; // so viele Bestellungen bleiben gespeichert
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const httpError = (status, message) => Object.assign(new Error(message), { status });
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const mapKey = (ch, key) => `${ch}|${key}`;

function chState(id) {
  // Kanäle des eigenen Druckportals sind von Haus aus an (sie brauchen keine Zugangsdaten)
  d.channels[id] ??= { enabled: Boolean(channels.get(id)?.meta.internal), config: {}, options: {}, auth: null, state: {} };
  const c = d.channels[id];
  c.options = { autoOrder: true, autoPlan: false, pollMin: 10, ...(c.options || {}) };
  c.state ??= {};
  return c;
}

class Sales {
  /** ctx: { production, broadcast, notify(list), moduleOn(), invoices, audit } */
  constructor(ctx) {
    this.ctx = ctx;
    this.pending = new Map(); // state -> { channel, verifier, redirectUri, at }
    this.busy = new Set();
    this.customers = new Customers({ broadcast: ctx.broadcast });
    this.stock = new Stock({ resolveRef: (r) => this.resolveRef(r), production: ctx.production, broadcast: ctx.broadcast, onChange: (refs) => this.stockChanged(refs) });
    this.boxes = new Boxes({ broadcast: ctx.broadcast });
    this.pushQueue = new Set();
    this.shopQueue = new Set(); // Lager-Schlüssel von Artikeln, deren Bestand ans Portal muss
    for (const id of channels.ids()) chState(id);
    this.catalog = new Articles({
      resolveRef: (r) => this.resolveRef(r),
      cleanParts: (list) => this.cleanParts(list),
      stock: this.stock,
      boxes: this.boxes,
      portal: () => ctx.portal?.() || null,
      broadcast: ctx.broadcast,
      weightOf: (a) => this.articleGrams({ weightG: a.weightG, parts: a.variants[0]?.parts || [] }),
    });
    // einmalig: alte Etsy-Zuordnungen (Artikel → Teile) werden zu Artikeln
    if (!d.mapMigrated) {
      const n = this.catalog.fromMappings(d.map, this.stock);
      d.mapMigrated = true;
      db.save();
      if (n) console.log(`Verkauf: ${n} Artikel aus den bisherigen Zuordnungen angelegt`);
    }
  }

  /** Kanal ist bereit zum Abrufen (verbunden bzw. Druckportal erreichbar eingerichtet) */
  chReady(id) {
    const a = channels.get(id);
    const c = chState(id);
    return Boolean(c.enabled && (a?.meta.internal ? a.ready() : c.auth));
  }

  get on() {
    return this.ctx.moduleOn?.() !== false;
  }

  save() {
    if (d.orders.length > KEEP) {
      const done = d.orders.filter((o) => !OPEN.has(this.statusOf(o))).sort((a, b) => String(a.importedAt).localeCompare(String(b.importedAt)));
      const drop = new Set(done.slice(0, d.orders.length - KEEP).map((o) => o.id));
      d.orders = d.orders.filter((o) => !drop.has(o.id));
    }
    db.save();
    this.ctx.broadcast('sales', null);
  }

  log(o, text) {
    o.log = [...(o.log || []), { at: now(), text: str(text, 300) }].slice(-50);
  }

  // ================================================================ Kanäle

  channelView(id) {
    const a = channels.get(id);
    const c = chState(id);
    const secret = new Set(a.meta.fields.filter((f) => f.secret).map((f) => f.key));
    const config = Object.fromEntries(Object.entries(c.config || {}).map(([k, v]) => [k, secret.has(k) && v ? MASK : v]));
    return {
      ...a.meta,
      enabled: Boolean(c.enabled),
      config,
      options: c.options,
      connected: a.meta.internal ? a.ready() : Boolean(c.auth?.refresh),
      account: c.auth ? { shopId: c.auth.shopId, shopName: c.auth.shopName, shopUrl: c.auth.shopUrl, refreshUntil: c.auth.refreshUntil } : null,
      state: c.state,
      stockSync: typeof a.setStock === 'function',
      internal: Boolean(a.meta.internal),
    };
  }

  view() {
    const k = d.dhl;
    return {
      channels: channels.ids().map((id) => this.channelView(id)),
      counts: this.counts(),
      dhl: { ...k, apiKey: k.apiKey ? MASK : '', password: k.password ? MASK : '', products: dhl.PRODUCTS.map(({ value, label }) => ({ value, label })), ready: Boolean(k.enabled && k.apiKey && (k.sandbox || (k.user && k.password && String(k.ekp).replace(/\D/g, '').length === 10))) },
      rules: d.rules,
    };
  }

  saveChannel(id, body = {}) {
    const a = channels.get(id);
    if (!a) throw httpError(404, 'Unbekannter Kanal');
    const c = chState(id);
    if (body.config) {
      const next = {};
      for (const f of a.meta.fields) {
        let v = body.config[f.key];
        if (typeof v === 'string') v = v.trim();
        if (f.secret && (v === MASK || v === undefined)) v = c.config?.[f.key];
        if (v !== undefined && v !== '') next[f.key] = String(v).slice(0, 500);
      }
      if (c.config?.keystring && next.keystring && next.keystring !== c.config.keystring) c.auth = null;
      c.config = next;
    }
    if (body.options) {
      const o = body.options;
      c.options = {
        autoOrder: o.autoOrder !== undefined ? Boolean(o.autoOrder) : c.options.autoOrder,
        autoPlan: o.autoPlan !== undefined ? Boolean(o.autoPlan) : c.options.autoPlan,
        pollMin: o.pollMin !== undefined ? Math.max(5, Math.min(240, Math.round(Number(o.pollMin) || 10))) : c.options.pollMin,
      };
    }
    if (body.enabled !== undefined) {
      if (body.enabled) for (const f of a.meta.fields) if (f.required && !c.config?.[f.key]) throw httpError(400, `Feld „${f.label}“ fehlt`);
      c.enabled = Boolean(body.enabled);
    }
    this.save();
    return this.channelView(id);
  }

  connectStart(id, redirectUri) {
    const a = channels.get(id);
    if (!a?.authStart) throw httpError(400, 'Dieser Kanal braucht keine Anmeldung');
    const c = chState(id);
    const redirect = str(c.config?.redirectUri || redirectUri, 500);
    const r = a.authStart(c.config || {}, redirect);
    for (const [k, v] of this.pending) if (Date.now() - v.at > 30 * 60_000) this.pending.delete(k);
    this.pending.set(r.state, { channel: id, verifier: r.verifier, redirectUri: redirect, at: Date.now() });
    return { url: r.url, redirectUri: redirect };
  }

  async connectFinish(id, { code, state, url } = {}) {
    if (url) {
      let u;
      try { u = new URL(String(url).trim()); } catch { throw httpError(400, 'Das ist keine vollständige Adresse'); }
      if (u.searchParams.get('error')) throw httpError(400, `Etsy: ${u.searchParams.get('error_description') || u.searchParams.get('error')}`);
      code = u.searchParams.get('code');
      state = u.searchParams.get('state');
    }
    const p = this.pending.get(String(state || ''));
    if (!code || !p) throw httpError(400, 'Anmeldung nicht gefunden oder abgelaufen – bitte nochmal „Verbinden“');
    const chId = id || p.channel;
    if (p.channel !== chId) throw httpError(400, 'Anmeldung gehört zu einem anderen Kanal');
    this.pending.delete(state);
    const a = channels.get(chId);
    const c = chState(chId);
    c.auth = await a.authFinish(c.config || {}, { code, verifier: p.verifier, redirectUri: p.redirectUri });
    c.enabled = true;
    c.state = { ...c.state, lastError: null, needsLogin: false, connectedAt: now() };
    this.save();
    this.sync(chId).catch(() => {});
    return this.channelView(chId);
  }

  disconnect(id) {
    const c = chState(id);
    c.auth = null;
    c.state = { ...c.state, lastError: null };
    this.save();
    return this.channelView(id);
  }

  async withAuth(id, fn) {
    const a = channels.get(id);
    const c = chState(id);
    if (a.meta.internal) {
      if (!a.ready()) throw httpError(409, 'Druckportal ist nicht verbunden (Webseiten → Verbindung)');
      return fn(a, c);
    }
    if (!c.auth) throw httpError(400, `${a.meta.label} ist nicht verbunden`);
    try {
      const next = await a.ensureToken(c.config, c.auth);
      if (next) { c.auth = next; db.save(); }
    } catch (err) {
      if (err.status === 401 || err.status === 400) { c.state.lastError = err.message; c.state.needsLogin = true; db.save(); }
      throw err;
    }
    c.state.needsLogin = false;
    return fn(a, c);
  }

  async testChannel(id) {
    return this.withAuth(id, (a, c) => a.test(c.config, c.auth));
  }

  // ================================================================ Abruf

  start() {
    this.timer = setInterval(() => this.tick().catch(() => {}), TICK);
    this.timer.unref?.();
    setTimeout(() => this.tick().catch(() => {}), 15_000).unref?.();
  }

  stop() {
    clearInterval(this.timer);
  }

  async tick() {
    if (!this.on) return;
    for (const id of channels.ids()) {
      const c = chState(id);
      if (!this.chReady(id)) continue;
      const due = !c.state.lastPoll || Date.now() - Date.parse(c.state.lastPoll) >= c.options.pollMin * 60_000;
      if (due) await this.sync(id).catch(() => {});
    }
    // Druckportal 1.8 verbunden: Shop-Artikel einmalig übernehmen (danach werden sie in PrintDock gepflegt)
    if (this.ctx.portal?.()?.shopArticles?.()) await this.catalog.importShop().catch((err) => console.warn(`Artikel aus dem Portal-Shop: ${err.message}`));
    await this.flushStock().catch(() => {});
  }

  /** Produktion hat sich geändert: Lager-Gutschriften, Status */
  onProduction() {
    if (!this.on) return;
    this.stock.credit();
  }

  async sync(id = null) {
    if (!id) {
      const out = {};
      for (const ch of channels.ids()) if (this.chReady(ch)) out[ch] = await this.sync(ch).catch((err) => ({ error: err.message }));
      return out;
    }
    if (this.busy.has(id)) return { busy: true };
    this.busy.add(id);
    const c = chState(id);
    const started = now();
    try {
      const res = await this.withAuth(id, async (a) => {
        const list = await a.fetchOrders(c.config, c.auth, { open: true });
        if (c.state.lastPoll) {
          const since = new Date(Date.parse(c.state.lastPoll) - 10 * 60_000).toISOString();
          const changed = await a.fetchOrders(c.config, c.auth, { open: false, since, max: 300 });
          for (const o of changed) if (!list.some((x) => x.extId === o.extId)) list.push(o);
        }
        return this.merge(id, list);
      });
      c.state = { ...c.state, lastPoll: started, lastOk: now(), lastError: null };
      this.save();
      if (res.added.length) this.ctx.notify?.(res.added.map((o) => this.orderView(o)));
      return { added: res.added.length, updated: res.updated };
    } catch (err) {
      c.state = { ...c.state, lastPoll: started, lastError: err.message };
      this.save();
      throw err;
    } finally {
      this.busy.delete(id);
    }
  }

  merge(channel, list) {
    const added = [];
    let updated = 0;
    for (const n of list) {
      const o = d.orders.find((x) => x.channel === channel && x.extId === n.extId);
      if (o) {
        const before = `${o.shipped}|${o.cancelled}|${o.paid}`;
        if (n.shipped && !o.shipped) { o.shipped = true; o.shippedAt ??= n.updatedAt || now(); this.log(o, 'Beim Kanal als versendet markiert'); }
        if (n.cancelled && !o.cancelled) {
          o.cancelled = true;
          this.log(o, 'Beim Kanal storniert');
          if (o.fromStock) this.stock.giveBack(o.id, `${o.number} (storniert)`);
        }
        o.paid = n.paid;
        if (n.productionId && !o.productionOrderId) { o.productionOrderId = n.productionId; this.log(o, 'Mit dem Auftrag aus dem Druckportal verbunden'); }
        o.buyer = { ...o.buyer, ...n.buyer, email: n.buyer.email || o.buyer?.email || '' };
        o.updatedAt = n.updatedAt;
        // Angebotsnummer für den Bestandsabgleich merken
        for (const it of n.items || []) { const m = d.map[mapKey(channel, it.key)]; if (m && it.listingId && !m.listingId) m.listingId = it.listingId; }
        if (before !== `${o.shipped}|${o.cancelled}|${o.paid}`) updated += 1;
        continue;
      }
      if (!n.paid || n.shipped || n.cancelled) continue;
      const { productionId, ...rest } = n;
      const order = { id: uid(), channel, ...rest, importedAt: now(), unseen: true, productionOrderId: productionId || null, fromStock: false, tracking: null, tags: [], hold: false, log: [] };
      this.log(order, 'Bestellung übernommen');
      const cust = this.customers.fromBuyer(order.buyer);
      order.customerId = cust?.id || null;
      for (const it of order.items || []) { const m = d.map[mapKey(channel, it.key)]; if (m && it.listingId) m.listingId = it.listingId; }
      d.orders.push(order);
      added.push(order);
      this.applyRules(order);
      // Shop: verkauft wird, was im Lager liegt – reicht der Bestand, gleich daraus versenden, sonst drucken
      const meta = channels.get(channel)?.meta || {};
      if (!order.hold && !order.productionOrderId && meta.preferStock && !order.ruleOpts?.noStock) {
        const need = this.stockNeed(order);
        const took = channel === 'shop' && this.catalog.importedAt() && order.createdAt && order.createdAt < this.catalog.importedAt();
        if (need?.length && took) { order.fromStock = true; this.log(order, 'Aus dem Lager (war im übernommenen Bestand schon abgezogen)'); }
        else if (need?.length && this.stock.enough(need)) { this.stock.consume(need, order.id, order.number); order.fromStock = true; this.log(order, 'Aus dem Lager (abgebucht)'); }
      }
      if (!order.hold && !order.fromStock) this.autoCreate(order);
      try { this.ctx.invoices?.onImported(this.orderView(order), cust); } catch { /* Rechnungen optional */ }
    }
    return { added, updated };
  }

  // ================================================================ Regeln

  ruleMatches(r, o) {
    const w = r.when || {};
    if (w.channel && w.channel !== o.channel) return false;
    if (w.text) {
      const t = String(w.text).toLowerCase();
      if (!(o.items || []).some((it) => [it.title, it.sku, it.variant].some((v) => String(v || '').toLowerCase().includes(t)))) return false;
    }
    if (w.country) {
      const neg = w.country.startsWith('!');
      const cs = w.country.replace('!', '').toUpperCase().split(/[,\s]+/).filter(Boolean);
      const hit = cs.includes(String(o.buyer?.country || '').toUpperCase());
      if (neg ? hit : !hit) return false;
    }
    if (w.minTotal != null && w.minTotal !== '' && Number(o.total) < Number(w.minTotal)) return false;
    if (w.maxTotal != null && w.maxTotal !== '' && Number(o.total) > Number(w.maxTotal)) return false;
    if (w.hasNote && !o.note && !(o.items || []).some((it) => it.personalization)) return false;
    if (w.gift && !o.gift) return false;
    return true;
  }

  applyRules(o) {
    o.ruleOpts = {};
    for (const r of d.rules) {
      if (!r.enabled || !this.ruleMatches(r, o)) continue;
      const t = r.then || {};
      if (t.tag) o.tags = [...new Set([...(o.tags || []), str(t.tag, 30)])];
      if (t.hold) o.hold = true;
      if (t.prio) o.ruleOpts.prio = Number(t.prio);
      if (t.plan === true || t.plan === false) o.ruleOpts.plan = t.plan;
      if (t.fromStock && !o.fromStock) {
        const list = this.stockNeed(o);
        if (list && list.every((p) => this.stock.qty(p.ref) >= p.qty)) {
          o.fromStock = true;
          this.stock.consume(list, o.id, o.number);
          this.log(o, `Regel „${r.name}“: aus dem Lager`);
        }
      }
      this.log(o, `Regel „${r.name}“ angewendet`);
    }
  }

  saveRule(id, body = {}) {
    let r = id ? d.rules.find((x) => x.id === id) : null;
    if (id && !r) throw httpError(404, 'Regel nicht gefunden');
    if (!r) { r = { id: uid(), enabled: true }; d.rules.push(r); }
    r.name = str(body.name, 80) || r.name || 'Regel';
    if (body.enabled !== undefined) r.enabled = Boolean(body.enabled);
    const w = body.when || {};
    r.when = { channel: str(w.channel, 20), text: str(w.text, 80), country: str(w.country, 60), minTotal: w.minTotal === '' || w.minTotal == null ? null : Number(w.minTotal), maxTotal: w.maxTotal === '' || w.maxTotal == null ? null : Number(w.maxTotal), hasNote: Boolean(w.hasNote), gift: Boolean(w.gift) };
    const t = body.then || {};
    r.then = { tag: str(t.tag, 30), hold: Boolean(t.hold), prio: [1, 2, 3].includes(Number(t.prio)) ? Number(t.prio) : null, plan: t.plan === true || t.plan === 'true' ? true : t.plan === false || t.plan === 'false' ? false : null, fromStock: Boolean(t.fromStock) };
    this.save();
    return d.rules;
  }

  deleteRule(id) {
    d.rules = d.rules.filter((x) => x.id !== id);
    this.save();
    return d.rules;
  }

  moveRule(id, dir) {
    const i = d.rules.findIndex((x) => x.id === id);
    const j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= d.rules.length) return d.rules;
    [d.rules[i], d.rules[j]] = [d.rules[j], d.rules[i]];
    this.save();
    return d.rules;
  }

  // ================================================================ Artikel-Zuordnung

  resolveRef(ref) {
    const av = this.catalog?.byKey(ref);
    if (av) return { name: this.catalog.label(av.article, av.variant), articleId: av.article.id, variantId: av.variant.id, color: av.variant.name, parts: av.variant.parts.map((p) => ({ ...p, target: this.resolveRef(p.ref) })) };
    const sm = String(ref || '').match(/^s:(.+)$/);
    if (sm) {
      if (!this.ctx.scadOn?.()) return null;
      const r = require('./scad').modelRef(sm[1]);
      return r ? { scadId: r.modelId, name: r.name } : null;
    }
    const m = String(ref || '').match(/^([fp]):(.+)$/);
    if (!m) return null;
    if (m[1] === 'p') { const p = parts.get(m[2]); return p ? { partId: p.id, name: p.name } : null; }
    const f = files.get(m[2]);
    return f ? { fileId: f.id, name: f.name } : null;
  }

  /** Was hinter einem Kanal-Artikel steckt: Artikel-Variante (Shop direkt, Etsy & Co. per Verknüpfung) oder ältere Teile-Zuordnung */
  entryOf(channel, key) {
    let av = this.catalog.byKey(key);
    const link = av ? null : d.map[mapKey(channel, key)];
    if (!av && link?.article) av = this.catalog.byKey(`a:${link.article}/${link.variant}`);
    if (av) return { parts: av.variant.parts, boxId: av.article.boxId, weightG: av.article.weightG, stockKey: stockKey(av.article, av.variant), article: av.article, variant: av.variant, link };
    if (link?.parts?.length) return { parts: link.parts, boxId: link.boxId, weightG: link.weightG, stockKey: null, link };
    return null;
  }

  mappingOf(channel, key) {
    if (channels.get(channel)?.meta.noMapping) return [];
    const m = this.entryOf(channel, key);
    if (!m?.parts?.length) return null;
    const list = m.parts.map((p) => ({ ...p, target: this.resolveRef(p.ref) }));
    return list.every((p) => p.target) ? list : null;
  }

  /** Was eine Bestellung aus dem Lager braucht – null, wenn nicht alles zugeordnet ist */
  stockNeed(o) {
    if (channels.get(o.channel)?.meta.noMapping) return null;
    const sum = new Map();
    for (const it of o.items || []) {
      const e = this.entryOf(o.channel, it.key);
      if (!e) return null;
      if (e.parts.some((p) => p.ref.startsWith('s:'))) return null; // personalisiert: nicht aus dem Lager
      // Artikel: fertige Stück der Variante; ältere Zuordnung: einzelne Teile
      if (e.stockKey) sum.set(e.stockKey, (sum.get(e.stockKey) || 0) + it.qty);
      else for (const p of e.parts) sum.set(p.ref, (sum.get(p.ref) || 0) + p.qty * it.qty);
    }
    return sum.size ? [...sum.entries()].map(([ref, qty]) => ({ ref, qty })) : null;
  }

  /** Kanal-Artikel (Etsy & Co.) aus Bestellungen und Verknüpfungen – zum Verknüpfen mit einem Artikel */
  articles() {
    const out = new Map();
    for (const o of d.orders) {
      if (channels.get(o.channel)?.meta.internal) continue;
      for (const it of o.items || []) {
        const k = mapKey(o.channel, it.key);
        const a = out.get(k) || { channel: o.channel, key: it.key, title: it.title, variant: it.variant, sku: it.sku, listingId: it.listingId, orders: 0, open: 0, lastAt: null };
        a.orders += 1;
        if (OPEN.has(this.statusOf(o))) a.open += 1;
        if (!a.lastAt || o.createdAt > a.lastAt) { a.lastAt = o.createdAt; a.title = it.title; a.variant = it.variant; }
        out.set(k, a);
      }
    }
    for (const [k, m] of Object.entries(d.map)) {
      if (out.has(k)) continue;
      const [channel, ...rest] = k.split('|');
      if (channels.get(channel)?.meta.internal) continue;
      out.set(k, { channel, key: rest.join('|'), title: m.title || rest.join('|'), variant: (m.article ? m.variantLabel : m.variant) || '', sku: '', listingId: m.listingId || null, orders: 0, open: 0, lastAt: m.at });
    }
    return [...out.values()].map((a) => {
      const m = d.map[mapKey(a.channel, a.key)];
      const e = this.entryOf(a.channel, a.key);
      const list = (e?.parts || []).map((p) => ({ ...p, target: this.resolveRef(p.ref) }));
      const mapped = Boolean(list.length && list.every((p) => p.target));
      return {
        ...a, listingId: a.listingId || m?.listingId || null,
        link: e?.article ? { key: e.stockKey, articleId: e.article.id, variantId: e.variant.id, name: this.catalog.label(e.article, e.variant) } : null,
        legacy: Boolean(m?.parts?.length), parts: list, mapped, broken: list.some((p) => !p.target),
        available: e?.stockKey ? this.stock.qty(e.stockKey) : mapped ? this.stock.available(list) : 0,
        stockMode: m?.stockMode || 'off', fixedQty: m?.fixedQty ?? 10, stockState: m?.stockState || null,
        boxId: e?.boxId || null, boxName: e?.boxId ? this.boxes.get(e.boxId)?.name || null : null, weightG: e?.weightG ?? null, partsG: mapped ? this.articleGrams(e) : null,
      };
    }).sort((a, b) => Number(Boolean(a.link) || a.mapped) - Number(Boolean(b.link) || b.mapped) || b.open - a.open || String(b.lastAt || '').localeCompare(String(a.lastAt || '')));
  }

  /** Teile-Liste prüfen (Artikel-Varianten, ältere Zuordnungen) */
  cleanParts(list = []) {
    return (Array.isArray(list) ? list : []).filter((p) => p?.ref).slice(0, 20).map((p) => {
      const tgt = this.resolveRef(p.ref);
      if (!tgt || tgt.parts) throw httpError(400, 'Teil, Datei oder Modell gibt es nicht mehr');
      const base = { ref: String(p.ref), qty: Math.max(1, Math.min(999, Math.round(Number(p.qty) || 1))), perPlate: Math.max(1, Math.min(500, Math.round(Number(p.perPlate) || 1))) };
      if (!tgt.scadId) return base;
      // Modell: Vorlage + welcher Parameter woher kommt (Personalisierung, Variante, Name …)
      const model = require('./scad').get(tgt.scadId);
      const bind = {};
      for (const [param, src] of Object.entries(p.bind || {})) {
        if (SCAD_SOURCES.includes(src) && model.parameters.some((x) => x.name === param)) bind[param] = src;
      }
      return { ...base, presetId: model.presets.some((x) => x.id === p.presetId) ? p.presetId : null, bind };
    });
  }

  /** Kanal-Artikel mit einer Artikel-Variante verknüpfen (key = "a:<Artikel>/<Variante>", leer = lösen) */
  linkArticle({ channel, key, article: target = '', title = '', variant = '', listingId, stockMode, fixedQty } = {}) {
    if (!channels.get(channel) || channels.get(channel).meta.internal) throw httpError(400, 'Unbekannter Kanal');
    const k = mapKey(channel, str(key, 300));
    const prev = d.map[k] || {};
    if (!target) delete d.map[k];
    else {
      const av = this.catalog.byKey(target);
      if (!av) throw httpError(400, 'Artikel gibt es nicht mehr');
      d.map[k] = {
        article: av.article.id, variant: av.variant.id,
        title: str(title || prev.title, 200),
        variantLabel: str(variant || prev.variantLabel || (prev.article ? '' : prev.variant), 200),
        listingId: str(listingId || prev.listingId, 30) || null,
        stockMode: ['off', 'stock', 'fixed'].includes(stockMode) ? stockMode : prev.stockMode || 'off',
        fixedQty: fixedQty !== undefined ? Math.max(1, Math.min(999, Math.round(Number(fixedQty) || 10))) : prev.fixedQty ?? 10,
        stockState: prev.stockState || null,
        at: now(),
      };
      if (d.map[k].stockMode !== 'off') this.pushQueue.add(k);
    }
    let created = 0;
    for (const o of d.orders) if (o.channel === channel && !o.productionOrderId && !o.hold && !o.fromStock && this.autoCreate(o)) created += 1;
    this.save();
    setTimeout(() => this.flushStock().catch(() => {}), 500).unref?.();
    return { created, articles: this.articles() };
  }

  saveMapping({ channel, key, parts: list = [], title = '', variant = '', stockMode, fixedQty, listingId, boxId, weightG } = {}) {
    if (!channels.get(channel)) throw httpError(400, 'Unbekannter Kanal');
    const k = mapKey(channel, str(key, 300));
    const clean = this.cleanParts(list);
    const prev = d.map[k] || {};
    if (!clean.length) delete d.map[k];
    else {
      d.map[k] = {
        parts: clean,
        title: str(title || prev.title, 200),
        variant: str(variant || prev.variant, 200),
        listingId: str(listingId || prev.listingId, 30) || null,
        stockMode: ['off', 'stock', 'fixed'].includes(stockMode) ? stockMode : prev.stockMode || 'off',
        fixedQty: fixedQty !== undefined ? Math.max(1, Math.min(999, Math.round(Number(fixedQty) || 10))) : prev.fixedQty ?? 10,
        stockState: prev.stockState || null,
        boxId: boxId !== undefined ? (boxId && this.boxes.get(boxId) ? boxId : null) : prev.boxId || null,
        weightG: weightG !== undefined ? (Number(weightG) > 0 ? Math.min(100000, Math.round(Number(weightG))) : null) : prev.weightG ?? null,
        at: now(),
      };
      if (d.map[k].stockMode !== 'off') this.pushQueue.add(k);
    }
    let created = 0;
    for (const o of d.orders) if (o.channel === channel && !o.productionOrderId && !o.hold && this.autoCreate(o)) created += 1;
    this.save();
    setTimeout(() => this.flushStock().catch(() => {}), 500).unref?.();
    return { created, articles: this.articles() };
  }

  // ================================================================ Bestand an den Kanal melden

  stockChanged(refs) {
    const set = new Set(refs);
    for (const [k, m] of Object.entries(d.map)) {
      if (m.stockMode !== 'stock') continue;
      const hit = m.article ? set.has(`a:${m.article}/${m.variant}`) : (m.parts || []).some((p) => set.has(p.ref));
      if (hit) this.pushQueue.add(k);
    }
    const shopKeys = refs.filter((r) => String(r).startsWith('a:'));
    if (shopKeys.length) for (const r of shopKeys) this.shopQueue.add(r);
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.flushStock().catch(() => {}), 3000);
    this.pushTimer.unref?.();
  }

  async flushStock() {
    if (this.shopQueue.size) {
      const keys = [...this.shopQueue];
      this.shopQueue.clear();
      await this.catalog.pushShopStock(keys).catch((err) => { for (const k of keys) this.shopQueue.add(k); console.warn(`Portal-Shop (Bestand): ${err.message}`); });
    }
    if (!this.pushQueue.size) return;
    const keys = [...this.pushQueue];
    this.pushQueue.clear();
    for (const k of keys) await this.pushStock(k).catch(() => {});
    db.save();
    this.ctx.broadcast('sales', null);
  }

  async pushStock(k) {
    const m = d.map[k];
    if (!m || m.stockMode === 'off') return null;
    const [channel, ...rest] = k.split('|');
    const key = rest.join('|');
    const a = channels.get(channel);
    const c = chState(channel);
    if (!a?.setStock || !this.chReady(channel)) return null;
    const qty = m.stockMode === 'fixed' ? m.fixedQty : m.article ? Math.max(0, Math.floor(this.stock.qty(`a:${m.article}/${m.variant}`))) : this.stock.available(m.parts);
    try {
      await this.withAuth(channel, (ad, cc) => ad.setStock(cc.config, cc.auth, { listingId: m.listingId, key }, qty));
      m.stockState = { at: now(), qty, error: null };
    } catch (err) {
      m.stockState = { at: now(), qty, error: err.message };
    }
    return m.stockState;
  }

  async syncArticleStock(channel, key) {
    const k = mapKey(channel, key);
    if (!d.map[k]) throw httpError(404, 'Artikel ist nicht zugeordnet');
    const st = await this.pushStock(k);
    db.save();
    if (st?.error) throw httpError(400, st.error);
    return this.articles();
  }

  // ================================================================ Bestellungen

  prodMap() {
    const m = new Map();
    try { for (const o of this.ctx.production.orders()) m.set(o.id, o); } catch { /* Aufträge aus */ }
    return m;
  }

  statusOf(o, prods = null) {
    if (o.cancelled) return 'storniert';
    if (o.shipped) return 'versendet';
    if (o.fromStock) return 'versandbereit';
    const p = o.productionOrderId ? (prods || this.prodMap()).get(o.productionOrderId) : null;
    if (p) return ['fertig', 'abgeschlossen'].includes(p.status) ? 'versandbereit' : 'produktion';
    if ((o.items || []).some((it) => !this.mappingOf(o.channel, it.key))) return 'zuordnen';
    if (o.hold) return 'angehalten';
    return 'neu';
  }

  orderView(o, prods = null, invIndex = null) {
    prods ??= this.prodMap();
    const p = o.productionOrderId ? prods.get(o.productionOrderId) : null;
    const items = (o.items || []).map((it) => ({ ...it, mapped: Boolean(this.mappingOf(o.channel, it.key)) }));
    const need = this.stockNeed(o);
    const inv = invIndex ? invIndex.get(o.id) : this.ctx.invoices?.forOrder(o.id);
    return {
      ...o,
      items,
      status: this.statusOf(o, prods),
      channelLabel: channels.get(o.channel)?.meta.label || o.channel,
      production: p ? { id: p.id, nr: p.nr, status: p.status, done: p.done, qty: p.qty } : null,
      inStock: Boolean(need && need.every((x) => this.stock.qty(x.ref) >= x.qty)),
      invoice: inv?.active ? { id: inv.active.id, number: inv.active.number, status: inv.active.status } : null,
      invoiceDraft: inv?.draft?.id || null,
      late: Boolean(o.shipBy && !o.shipped && !o.cancelled && o.shipBy.slice(0, 10) < now().slice(0, 10)),
      label: o.label ? { shipmentNo: o.label.shipmentNo, product: o.label.product, sandbox: o.label.sandbox, at: o.label.at } : null,
      pack: this.packOf(o),
      scad: SCAD_BUSY.has(o.id) || o.scadError || Object.keys(o.scadParts || {}).length ? { busy: SCAD_BUSY.has(o.id), error: o.scadError || null, parts: Object.values(o.scadParts || {}).map((x) => ({ partId: x.partId, name: parts.get(x.partId)?.name || null })) } : null,
    };
  }

  invoiceIndex() {
    const m = new Map();
    const inv = this.ctx.invoices;
    if (!inv) return m;
    const list = inv.list();
    for (const r of list.records) {
      const id = r.source?.salesOrderId;
      if (!id) continue;
      const e = m.get(id) || { active: null, draft: null };
      if (r.type === 'rechnung' && r.status !== 'storniert') e.active = r;
      m.set(id, e);
    }
    for (const x of list.drafts) if (x.source?.salesOrderId) { const e = m.get(x.source.salesOrderId) || { active: null, draft: null }; e.draft = { id: x.id }; m.set(x.source.salesOrderId, e); }
    return m;
  }

  orders({ status = '', customerId = '' } = {}) {
    const prods = this.prodMap();
    const idx = this.invoiceIndex();
    const want = status ? new Set(String(status).split(',')) : null;
    return d.orders
      .filter((o) => !customerId || o.customerId === customerId)
      .map((o) => this.orderView(o, prods, idx))
      .filter((o) => !want || want.has(o.status) || (want.has('offen') && OPEN.has(o.status)))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  get(id) {
    const o = d.orders.find((x) => x.id === id);
    if (!o) throw httpError(404, 'Bestellung nicht gefunden');
    return o;
  }

  order(id) {
    return this.orderView(this.get(id));
  }

  counts() {
    const prods = this.prodMap();
    const c = { neu: 0, zuordnen: 0, angehalten: 0, produktion: 0, versandbereit: 0, unseen: 0, late: 0, stockLow: 0 };
    for (const o of d.orders) {
      const st = this.statusOf(o, prods);
      if (c[st] !== undefined) c[st] += 1;
      if (o.unseen && OPEN.has(st)) c.unseen += 1;
      if (OPEN.has(st) && o.shipBy && o.shipBy.slice(0, 10) < now().slice(0, 10)) c.late += 1;
    }
    c.stockLow = this.stock.list().filter((x) => x.low).length;
    return c;
  }

  seen(id = null) {
    for (const o of d.orders) if (!id || o.id === id) o.unseen = false;
    this.save();
    return this.counts();
  }

  autoCreate(o) {
    if (channels.get(o.channel)?.meta.noMapping) return false; // Auftragsdruck: Auftrag kommt über das Druckportal
    const c = chState(o.channel);
    if (!c.options.autoOrder || o.productionOrderId || o.fromStock || o.cancelled || o.shipped || o.hold) return false;
    if ((o.items || []).some((it) => !this.mappingOf(o.channel, it.key))) return false;
    if (this.scadPending(o).length) {
      // personalisierte Teile erst rendern, danach den Auftrag anlegen – höchstens zweimal automatisch
      // (scheitert es, z. B. weil der Speicher nicht reicht, kein Endlos-Versuch bei jedem Start)
      if (!SCAD_BUSY.has(o.id) && (o.scadTries || 0) < 2) this.prepareScad(o.id).then(() => { if (this.autoCreate(o)) this.save(); }).catch(() => {});
      return false;
    }
    try {
      const plan = o.ruleOpts?.plan ?? c.options.autoPlan;
      this.createProduction(o.id, { plan, quiet: true });
      return true;
    } catch (err) {
      this.log(o, `Auftrag automatisch anlegen ging nicht: ${err.message}`);
      return false;
    }
  }

  createProduction(id, { plan = false, quiet = false } = {}) {
    const o = this.get(id);
    if (o.productionOrderId && this.prodMap().has(o.productionOrderId)) throw httpError(409, 'Für diese Bestellung gibt es schon einen Auftrag');
    if (o.cancelled || o.shipped) throw httpError(409, 'Bestellung ist schon versendet oder storniert');
    const missing = (o.items || []).filter((it) => !this.mappingOf(o.channel, it.key));
    if (missing.length) throw httpError(400, `Erst zuordnen: ${missing.map((it) => it.title).join(', ').slice(0, 200)}`);
    if (o.fromStock) { this.stock.giveBack(o.id, `${o.number} (wird gedruckt)`); o.fromStock = false; }
    const needScad = this.scadPending(o);
    if (needScad.length) throw httpError(409, 'Die personalisierten Teile werden noch erzeugt – gleich noch einmal versuchen');
    const pos = new Map();
    for (const it of o.items) {
      this.mappingOf(o.channel, it.key).forEach((p, idx) => {
        const target = p.target.scadId ? { partId: o.scadParts[`${it.key}#${idx}`].partId } : p.target;
        const k = `${target.partId ? `p:${target.partId}` : p.ref}|${p.perPlate}`;
        const cur = pos.get(k) || { ...(target.partId ? { partId: target.partId } : { fileId: target.fileId }), qty: 0, perPlate: p.perPlate, notes: [] };
        cur.qty += it.qty * p.qty;
        const n = [it.variant, it.personalization].filter(Boolean).join(' · ');
        if (n) cur.notes.push(`${it.qty}× ${n}`);
        pos.set(k, cur);
      });
    }
    const label = channels.get(o.channel)?.meta.label || o.channel;
    const notes = [
      `${label}-Bestellung ${o.number}`,
      ...o.items.map((it) => `• ${it.qty}× ${it.title}${it.variant ? ` (${it.variant})` : ''}${it.personalization ? ` – ${it.personalization}` : ''}`),
      o.note ? `\nNachricht vom Käufer:\n${o.note}` : '',
      o.gift ? `\nGeschenk${o.giftMessage ? `: ${o.giftMessage}` : ''}` : '',
      o.tags?.length ? `\nMarkierung: ${o.tags.join(', ')}` : '',
    ].filter(Boolean).join('\n');
    const view = this.ctx.production.saveOrder({
      title: `${label} ${o.number} · ${o.buyer?.name || ''}`.trim().slice(0, 120),
      customer: o.buyer?.name || label,
      due: o.shipBy ? o.shipBy.slice(0, 10) : null,
      prio: o.ruleOpts?.prio || 2,
      notes,
      positions: [...pos.values()].map((p) => ({ ...(p.partId ? { partId: p.partId } : { fileId: p.fileId }), qty: p.qty, perPlate: p.perPlate, note: p.notes.join('; ').slice(0, 200) })),
    });
    o.productionOrderId = view.id;
    o.hold = false;
    this.log(o, `Auftrag ${view.nr} angelegt`);
    let planned = '';
    if (plan) {
      try { this.ctx.production.planOrder(view.id); planned = ' und eingeplant'; this.log(o, 'Eingeplant'); } catch (err) { planned = ` – einplanen ging nicht: ${err.message}`; this.log(o, `Einplanen ging nicht: ${err.message}`); }
    }
    if (!quiet) this.save();
    return { message: `Auftrag ${view.nr} angelegt${planned}.`, order: this.orderView(o) };
  }

  /** Aus dem Lager versenden (bucht die Teile ab) bzw. zurücknehmen (bucht zurück) */
  setFromStock(id, on = true) {
    const o = this.get(id);
    if (o.shipped || o.cancelled) throw httpError(409, 'Bestellung ist schon versendet oder storniert');
    if (Boolean(on) === Boolean(o.fromStock)) return this.orderView(o);
    if (on) {
      const need = this.stockNeed(o);
      if (need) this.stock.consume(need, o.id, o.number);
      o.fromStock = true;
      o.hold = false;
      this.log(o, need ? 'Aus dem Lager (abgebucht)' : 'Aus dem Lager (ohne Zuordnung – nichts abgebucht)');
    } else {
      this.stock.giveBack(o.id, o.number);
      o.fromStock = false;
      this.log(o, 'Doch drucken (Lager zurückgebucht)');
    }
    this.save();
    return this.orderView(o);
  }

  setHold(id, on = true) {
    const o = this.get(id);
    o.hold = Boolean(on);
    this.log(o, on ? 'Angehalten' : 'Weiter');
    if (!on) this.autoCreate(o);
    this.save();
    return this.orderView(o);
  }

  async ship(id, { carrier = 'other', code = '', push = true } = {}) {
    const o = this.get(id);
    if (o.shipped) throw httpError(409, 'Schon versendet');
    if (o.cancelled) throw httpError(409, 'Bestellung ist storniert');
    const tracking = { carrier: str(carrier, 40) || 'other', code: str(code, 80), at: now(), pushed: false };
    if (push) {
      await this.withAuth(o.channel, (a, c) => a.ship(c.config, c.auth, o.extId, { ...tracking, order: o }));
      tracking.pushed = true;
    }
    o.tracking = tracking;
    o.shipped = true;
    o.shippedAt = tracking.at;
    o.unseen = false;
    this.log(o, push ? `Versendet${tracking.code ? ` (${tracking.code})` : ''} – an ${channels.get(o.channel)?.meta.label || o.channel} gemeldet` : 'In PrintDock als versendet markiert');
    this.closeProduction(o);
    this.save();
    // Rechnung beim Versand (falls eingestellt)
    let invoice = null;
    try {
      const cust = o.customerId ? this.customers.list().find((c) => c.id === o.customerId) : null;
      invoice = await this.ctx.invoices?.onShipped(this.orderView(o), cust);
      if (invoice) { this.log(o, `Rechnung ${invoice.number} erstellt`); this.save(); }
    } catch (err) {
      this.log(o, `Rechnung ging nicht: ${err.message}`);
      this.save();
    }
    return this.orderView(o);
  }

  closeProduction(o) {
    if (!o.productionOrderId) return;
    try {
      const p = this.prodMap().get(o.productionOrderId);
      if (p && p.status === 'fertig') this.ctx.production.archiveOrder(p.id, true);
    } catch { /* bleibt offen */ }
  }

  unlinkProduction(id) {
    const o = this.get(id);
    o.productionOrderId = null;
    this.log(o, 'Verbindung zum Auftrag gelöst');
    this.save();
    return this.orderView(o);
  }

  remove(id) {
    const o = this.get(id);
    if (OPEN.has(this.statusOf(o)) && !o.cancelled) throw httpError(409, 'Nur versendete oder stornierte Bestellungen lassen sich entfernen');
    d.orders = d.orders.filter((x) => x.id !== id);
    this.save();
  }

  // ================================================================ Rechnung, Lieferschein

  invoiceDraft(id) {
    const o = this.get(id);
    if (!this.ctx.invoices) throw httpError(400, 'Rechnungen sind nicht verfügbar');
    const cust = o.customerId ? this.customers.list().find((c) => c.id === o.customerId) : null;
    return this.ctx.invoices.draftFromOrder(this.orderView(o), { customer: cust });
  }

  async deliveryNote(id) {
    const o = this.get(id);
    const r = await this.ctx.invoices.deliveryNote(this.orderView(o));
    if (!o.deliveryNo) { o.deliveryNo = r.number; this.log(o, `Lieferschein ${r.number}`); this.save(); }
    return r;
  }

  // ================================================================ Modelle (OpenSCAD): personalisierte Teile

  /** Posten mit Modell, für die noch kein Teil erzeugt wurde */
  scadPending(o) {
    const out = [];
    for (const it of o.items || []) {
      (this.mappingOf(o.channel, it.key) || []).forEach((p, idx) => {
        if (!p.target?.scadId) return;
        const k = `${it.key}#${idx}`;
        const have = o.scadParts?.[k];
        if (!have || !parts.get(have.partId)) out.push({ it, p, k });
      });
    }
    return out;
  }

  /** Personalisierte Teile einer Bestellung rendern (Text aus der Bestellung → Parameter des Modells) */
  async prepareScad(id, { manual = false } = {}) {
    const o = this.get(id);
    if (SCAD_BUSY.has(o.id)) return this.orderView(o);
    const todo = this.scadPending(o);
    if (!todo.length) return this.orderView(o);
    SCAD_BUSY.add(o.id);
    o.scadError = null;
    o.scadTries = manual ? 1 : (o.scadTries || 0) + 1;
    this.save(); // Versuch merken, bevor gerechnet wird
    try {
      const scad = require('./scad');
      o.scadParts ??= {};
      for (const { it, p, k } of todo) {
        const r = await scad.personalize({ modelId: p.target.scadId, presetId: p.presetId, bind: p.bind }, it, o);
        o.scadParts[k] = { partId: r.partId, fileId: r.fileId };
        this.log(o, `Personalisiertes Teil ${r.created ? 'erzeugt' : 'wiederverwendet'}: ${parts.get(r.partId)?.name || ''}`);
        if (r.created) this.ctx.onScadPart?.(r.partId);
      }
    } catch (err) {
      o.scadError = err.message;
      this.log(o, `Personalisiertes Teil erzeugen ging nicht: ${err.message}`);
      throw err;
    } finally {
      SCAD_BUSY.delete(o.id);
      this.save();
    }
    o.scadTries = 0;
    return this.orderView(o);
  }

  async createProductionAsync(id, opts) {
    const o = this.get(id);
    const a = channels.get(o.channel);
    if (a?.meta.noMapping) {
      // Auftragsdruck: Auftrag mit den hochgeladenen Dateien über das Druckportal anlegen
      if (o.productionOrderId && this.prodMap().has(o.productionOrderId)) throw httpError(409, 'Für diese Bestellung gibt es schon einen Auftrag');
      const pdId = await a.createProduction(o.extId);
      if (!pdId) throw httpError(502, 'Auftrag konnte nicht angelegt werden');
      o.productionOrderId = pdId;
      this.log(o, 'Auftrag mit den Dateien aus dem Druckportal angelegt');
      if (opts?.plan) { try { this.ctx.production.planOrder(pdId); } catch (err) { this.log(o, `Einplanen ging nicht: ${err.message}`); } }
      this.save();
      return { message: 'Auftrag angelegt.', order: this.orderView(o) };
    }
    await this.prepareScad(id, { manual: true });
    return this.createProduction(id, opts);
  }

  // ================================================================ Versandkarton und Gewicht

  /** Gramm Filament für ein Teil/eine Datei (aus der Druckdatei, geteilt durch Stück je Platte) – null = unbekannt */
  refGrams(ref, perPlate = 1) {
    const m = String(ref || '').match(/^([fp]):(.+)$/);
    if (!m) return null;
    let g = null;
    if (m[1] === 'f') g = files.get(m[2])?.meta?.filamentG ?? null;
    else g = parts.variants(m[2]).find((f) => f.printable && f.meta?.filamentG)?.meta?.filamentG ?? null;
    return g ? g / Math.max(1, perPlate || 1) : null;
  }

  /** Gewicht eines verkauften Artikels: eigene Angabe oder Summe der Teile – null, wenn etwas fehlt */
  articleGrams(m) {
    if (!m) return null;
    if (m.weightG) return m.weightG;
    let sum = 0;
    for (const p of m.parts || []) {
      const g = this.refGrams(p.ref, p.perPlate);
      if (g == null) return null;
      sum += g * p.qty;
    }
    return Math.round(sum * 10) / 10;
  }

  /** Karton und Versandgewicht einer Bestellung */
  packOf(o) {
    let goods = 0;
    let missing = false;
    let auto = null;
    for (const it of o.items || []) {
      const m = this.entryOf(o.channel, it.key);
      const g = this.articleGrams(m);
      if (g == null) missing = true;
      else goods += g * it.qty;
      const b = m?.boxId ? this.boxes.get(m.boxId) : null;
      if (b && (!auto || b.l * b.w * b.h > auto.l * auto.w * auto.h)) auto = b;
    }
    const box = (o.boxId && this.boxes.get(o.boxId)) || auto;
    if (!box) return { boxId: null, goodsG: Math.round(goods), missing, weightG: null };
    const info = this.boxes.info(box);
    const weight = goods + (info.boxG || 0) + (box.padG || 0);
    const ship = this.boxes.shipFormat(info.outer || { l: 0, w: 0, h: 0 }, weight, box);
    return {
      boxId: box.id, boxName: box.name, auto: !o.boxId, dims: `${box.l} × ${box.w} × ${box.h}`,
      goodsG: Math.round(goods), boxG: Math.round(info.boxG || 0), padG: box.padG || 0, missing,
      weightG: Math.ceil(weight / 10) * 10, format: ship.format, hint: ship.hint,
      engrave: this.engraveText(o, box),
    };
  }

  engraveText(o, box) {
    if (o.engraveText != null) return o.engraveText;
    const tpl = box?.engraveText || this.boxes.view().settings.template;
    return this.boxes.fillTemplate(tpl, o, { shop: this.ctx.invoices?.company()?.name || '' });
  }

  setOrderBox(id, { boxId, engraveText } = {}) {
    const o = this.get(id);
    if (boxId !== undefined) {
      if (boxId && !this.boxes.get(boxId)) throw httpError(400, 'Karton gibt es nicht');
      o.boxId = boxId || null;
    }
    if (engraveText !== undefined) o.engraveText = engraveText === null ? null : str(engraveText, 200);
    this.save();
    return this.orderView(o);
  }

  orderBoxFile(id, { format = 'lbrn2', text } = {}) {
    const o = this.get(id);
    const p = this.packOf(o);
    if (!p.boxId) throw httpError(400, 'Für diese Bestellung ist kein Karton gewählt');
    const f = this.boxes.file(p.boxId, { format, count: 1, text: text ?? p.engrave });
    return { ...f, name: `Karton_${o.number}.${f.name.split('.').pop()}` };
  }

  /** Kartons für mehrere Bestellungen auf Bögen verteilen (jeder mit eigener Gravur) */
  boxPlan(ids = []) {
    const list = [];
    const skipped = [];
    for (const id of ids.slice(0, 200)) {
      const o = d.orders.find((x) => x.id === id);
      if (!o) continue;
      const p = this.packOf(o);
      if (!p.boxId) { skipped.push({ ref: o.number, why: 'kein Karton zugeordnet' }); continue; }
      list.push({ ref: o.number, orderId: o.id, boxId: p.boxId, text: p.engrave });
    }
    const r = this.boxes.plan(list);
    return { sheets: r.sheets, skipped: [...skipped, ...r.skipped] };
  }

  boxPlanView(ids = []) {
    const r = this.boxPlan(ids);
    return {
      sheets: r.sheets.map((sh, i) => ({ n: i + 1, orders: sh.items.map((it) => ({ number: it.ref, box: this.boxes.get(it.boxId)?.name || '' })), svg: this.boxes.sheetPreview(sh.items) })),
      skipped: r.skipped,
    };
  }

  boxPlanFile(ids, sheetNo = 1, format = 'lbrn2') {
    const r = this.boxPlan(ids);
    const sh = r.sheets[Math.max(0, Number(sheetNo) - 1)];
    if (!sh) throw httpError(404, 'Diesen Bogen gibt es nicht');
    return this.boxes.renderPlan(sh, { format, name: `Kartons_Bogen${sheetNo}_von_${r.sheets.length}` });
  }

  /** Offene Bestellungen, für die ein Karton feststeht – für „Kartons lasern“ */
  boxCandidates() {
    const prods = this.prodMap();
    return d.orders.filter((o) => ['neu', 'zuordnen', 'produktion', 'versandbereit', 'angehalten'].includes(this.statusOf(o, prods)))
      .map((o) => ({ id: o.id, number: o.number, buyer: o.buyer?.name || '', status: this.statusOf(o, prods), boxCut: o.boxCut || null, pack: this.packOf(o) }))
      .sort((a, b) => Number(Boolean(a.boxCut)) - Number(Boolean(b.boxCut)) || String(a.number).localeCompare(String(b.number)));
  }

  markBoxCut(ids = [], on = true) {
    for (const id of ids) {
      const o = d.orders.find((x) => x.id === id);
      if (!o) continue;
      o.boxCut = on ? now() : null;
      if (on) this.log(o, 'Karton gelasert');
    }
    this.save();
    return { ok: true };
  }

  // ================================================================ DHL

  saveDhl(body = {}) {
    const k = d.dhl;
    for (const key of ['apiKey', 'password']) if (body[key] !== undefined && body[key] !== MASK) k[key] = str(body[key], 200);
    for (const key of ['user', 'printFormat']) if (body[key] !== undefined) k[key] = str(body[key], 100);
    if (body.ekp !== undefined) k.ekp = String(body.ekp).replace(/\D/g, '').slice(0, 10);
    if (body.participation !== undefined) k.participation = String(body.participation).replace(/\D/g, '').slice(0, 2).padStart(2, '0');
    if (body.product !== undefined) k.product = dhl.PRODUCTS.some((p) => p.value === body.product) ? body.product : 'V01PAK';
    if (body.weightG !== undefined) k.weightG = Math.max(10, Math.min(31500, Math.round(Number(body.weightG) || 500)));
    for (const key of ['enabled', 'sandbox', 'notifyBuyer']) if (body[key] !== undefined) k[key] = Boolean(body[key]);
    this.save();
    return this.view().dhl;
  }

  shipper() {
    const c = this.ctx.invoices?.company() || {};
    if (!c.name || !c.street || !c.zip || !c.city) throw httpError(400, 'Absender fehlt – bitte die Firmendaten unter Verkauf → Firma & Belege eintragen');
    return c;
  }

  async dhlTest() {
    return dhl.test(d.dhl, this.shipper());
  }

  async createLabel(id, { weightG, product } = {}) {
    const o = this.get(id);
    if (!d.dhl.enabled) throw httpError(400, 'DHL ist nicht eingerichtet (Verkauf → Firma & Belege → DHL)');
    if (o.label && !o.label.cancelled) throw httpError(409, `Es gibt schon ein Etikett (${o.label.shipmentNo})`);
    weightG = Number(weightG) || this.packOf(o).weightG || d.dhl.weightG;
    // ohne Anschrift in der Bestellung (z. B. Auftragsdruck): Anschrift aus der Kundenkarte
    let consignee = o.buyer || {};
    if (!consignee.street && o.customerId) {
      const c = this.customers.list().find((x) => x.id === o.customerId);
      if (c?.street) consignee = { ...consignee, name: c.name || consignee.name, street: c.street, street2: c.street2 || '', zip: c.zip, city: c.city, state: c.state || '', country: c.country || consignee.country };
    }
    if (!consignee.street || !consignee.zip) throw httpError(400, 'Für das Etikett fehlt die Anschrift – bitte in der Kundenkarte eintragen');
    const r = await dhl.createLabel(d.dhl, { shipper: this.shipper(), consignee, weightG, product, refNo: `${o.channel}-${o.number}`, email: o.buyer?.email });
    fs.mkdirSync(LABEL_DIR, { recursive: true });
    const file = `${r.shipmentNo}.pdf`;
    fs.writeFileSync(path.join(LABEL_DIR, file), r.pdf);
    o.label = { shipmentNo: r.shipmentNo, file, product: r.product, sandbox: r.sandbox, at: now(), weightG: Number(weightG) || d.dhl.weightG };
    this.log(o, `DHL-Etikett ${r.shipmentNo}${r.sandbox ? ' (Sandbox – nicht gültig)' : ''}`);
    this.save();
    return { order: this.orderView(o), warnings: r.warnings };
  }

  labelFile(id) {
    const o = this.get(id);
    if (!o.label?.file) throw httpError(404, 'Kein Etikett vorhanden');
    return { buf: fs.readFileSync(path.join(LABEL_DIR, o.label.file)), name: `DHL_${o.label.shipmentNo}.pdf` };
  }

  async cancelLabel(id) {
    const o = this.get(id);
    if (!o.label) throw httpError(404, 'Kein Etikett vorhanden');
    if (o.shipped) throw httpError(409, 'Bestellung ist schon versendet');
    await dhl.cancelLabel(d.dhl, o.label.shipmentNo);
    this.log(o, `DHL-Etikett ${o.label.shipmentNo} storniert`);
    o.label = null;
    this.save();
    return this.orderView(o);
  }

  // ================================================================ Kunden

  /**
   * Bestellungen aus anderen Quellen (Druckportal, Portal-Shop) dem gemeinsamen Kundenstamm zuordnen.
   * Kunden werden erst angelegt, wenn aus der Anfrage ein Auftrag geworden ist (bestätigt/bezahlt).
   */
  linkExternal(items) {
    d.ext ??= {};
    let changed = false;
    for (const it of items) {
      if (it.src === 'sales') continue;
      const known = d.ext[it.key];
      const confirmed = ['produktion', 'versand', 'erledigt'].includes(it.status) || (it.src === 'portal' && it.detail === 'bestaetigt');
      if (!known && !confirmed) continue;
      if (!known) {
        if (!it.buyer?.name && !it.buyer?.email) continue;
        const c = this.customers.fromBuyer({ name: it.buyer.name || it.buyer.company, email: it.buyer.email });
        if (!c) continue;
        if (it.buyer.company && !c.company) c.company = it.buyer.company;
        if (it.buyer.phone && !c.phone) c.phone = it.buyer.phone;
        d.ext[it.key] = { customerId: c.id, src: it.src, srcLabel: it.srcLabel, ref: it.ref, number: it.number, at: it.at, total: it.total, status: it.status };
        changed = true;
      } else if (known.status !== it.status || known.total !== it.total) {
        Object.assign(known, { status: it.status, total: it.total });
        changed = true;
      }
      it.customerId = d.ext[it.key].customerId;
    }
    if (changed) { this.customers.save(); this.save(); }
  }

  customerList() {
    const stats = new Map();
    for (const e of Object.values(d.ext || {})) {
      const s = stats.get(e.customerId) || { orders: 0, revenue: 0, lastAt: null, channels: new Set() };
      s.orders += 1;
      if (e.status !== 'storniert') s.revenue += Number(e.total) || 0;
      if (!s.lastAt || e.at > s.lastAt) s.lastAt = e.at;
      s.channels.add(e.src === 'shop' ? 'Portal-Shop' : 'Druckportal');
      stats.set(e.customerId, s);
    }
    for (const o of d.orders) {
      if (!o.customerId) continue;
      const s = stats.get(o.customerId) || { orders: 0, revenue: 0, lastAt: null, channels: new Set() };
      s.orders += 1;
      if (!o.cancelled) s.revenue += Number(o.total) || 0;
      if (!s.lastAt || o.createdAt > s.lastAt) s.lastAt = o.createdAt;
      s.channels.add(channels.get(o.channel)?.meta.label || o.channel);
      stats.set(o.customerId, s);
    }
    return this.customers.list().map((c) => {
      const s = stats.get(c.id) || { orders: 0, revenue: 0, lastAt: null, channels: new Set() };
      return { ...c, orders: s.orders, revenue: Math.round(s.revenue * 100) / 100, lastAt: s.lastAt, channels: [...s.channels] };
    }).sort((a, b) => String(b.lastAt || b.createdAt).localeCompare(String(a.lastAt || a.createdAt)));
  }

  customer(id) {
    const c = this.customerList().find((x) => x.id === id);
    if (!c) throw httpError(404, 'Kunde nicht gefunden');
    const invoices = this.ctx.invoices ? this.ctx.invoices.list().records.filter((r) => r.customerId === id || d.orders.some((o) => o.customerId === id && o.id === r.source?.salesOrderId)) : [];
    const external = Object.entries(d.ext || {}).filter(([, e]) => e.customerId === id).map(([key, e]) => ({ key, ...e })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { ...c, orderList: this.orders({ customerId: id }), external, invoices };
  }
}

module.exports = { Sales, OPEN: [...OPEN] };

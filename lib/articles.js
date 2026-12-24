// Artikel: was verkauft wird – einmal in PrintDock gepflegt, in den Kanälen veröffentlicht bzw. verknüpft.
//
//   Artikel ──Varianten──▶ was gedruckt wird (Teile, Dateien, Modelle; Sets mit Stückzahl)
//      │                    Lager je Variante (fertige, verkaufbare Stück): Schlüssel "a:<Artikel>/<Variante>"
//      ├─ Portal-Shop: wird mit Texten, Bildern und Bestand ins Druckportal übertragen
//      └─ Etsy & Co.: Kanal-Artikel werden einer Variante zugeordnet (lib/sales.js, d.map)
//
// Bilder liegen in PrintDock (DATA_DIR/artikel-bilder) und werden beim Übertragen ins Portal hochgeladen.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { store, DATA_DIR } = require('./store');

const IMG_DIR = path.join(DATA_DIR, 'artikel-bilder');
const db = store('artikel.json', {});
const d = db.data;
d.articles ??= [];
d.seq ??= 0;
d.imported ??= false; // Shop-Artikel aus dem Portal schon einmal übernommen?

const httpError = (status, message) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const sid = () => crypto.randomBytes(5).toString('hex');
const IMG_RE = /^[a-f0-9]{16}\.(webp|jpg|png)$/;

/** Lager-Schlüssel einer Variante */
const stockKey = (a, v) => `a:${a.id}/${v.id}`;

class Articles {
  /** ctx: { resolveRef(ref), cleanParts(list) → geprüfte Teile-Liste, stock (Lager), boxes, portal() → Portal-Verbindung, broadcast } */
  constructor(ctx) {
    this.ctx = ctx;
    this.syncing = new Set();
  }

  save() {
    db.save();
    this.ctx.broadcast?.('sales', null);
  }

  all() { return d.articles; }

  get(id) {
    const a = d.articles.find((x) => x.id === id);
    if (!a) throw httpError(404, 'Artikel nicht gefunden');
    return a;
  }

  /** "a:<Artikel>/<Variante>" → { article, variant } oder null */
  byKey(key) {
    const m = String(key || '').match(/^a:([^/]+)\/(.+)$/);
    if (!m) return null;
    const a = d.articles.find((x) => x.id === m[1]);
    const v = a?.variants.find((x) => x.id === m[2]);
    return v ? { article: a, variant: v } : null;
  }

  /** Zeitpunkt der Übernahme aus dem Portal-Shop (oder null) */
  importedAt() { return d.importedAt || null; }

    label(a, v) {
    return v && a.variants.length > 1 ? `${a.name} · ${v.name}` : a.name;
  }

  // ================================================================ Ansicht

  view(a) {
    const stock = this.ctx.stock;
    return {
      ...a,
      images: a.images.map((n) => ({ name: n, url: `api/sales/items/images/${n}` })),
      variants: a.variants.map((v) => {
        const key = stockKey(a, v);
        const it = stock.itemOf?.(key);
        return {
          ...v,
          key,
          parts: v.parts.map((p) => ({ ...p, target: this.ctx.resolveRef(p.ref) })),
          mapped: Boolean(v.parts.length && v.parts.every((p) => this.ctx.resolveRef(p.ref))),
          stock: stock.qty(key),
          min: it?.min || 0,
          incoming: stock.incoming?.(key) || 0,
        };
      }),
      boxName: a.boxId ? this.ctx.boxes?.get(a.boxId)?.name || null : null,
    };
  }

  list() {
    return d.articles.map((a) => this.view(a)).sort((x, y) => (x.category || '').localeCompare(y.category || '') || x.name.localeCompare(y.name));
  }

  /** Auswahl für Zuordnungen: alle Varianten */
  options() {
    return d.articles.flatMap((a) => a.variants.map((v) => ({ key: stockKey(a, v), articleId: a.id, variantId: v.id, name: this.label(a, v) })));
  }

  // ================================================================ Anlegen, ändern, löschen

  save_(body = {}, id = null) {
    const prev = id ? this.get(id) : null;
    const name = str(body.name ?? prev?.name, 120);
    if (!name) throw httpError(400, 'Bitte einen Namen angeben');
    const variantsIn = Array.isArray(body.variants) ? body.variants : prev?.variants || [];
    const variants = [];
    for (const v of variantsIn.slice(0, 50)) {
      const vn = str(v?.name, 60);
      if (!vn) continue;
      const old = prev?.variants.find((x) => x.id === v.id);
      variants.push({
        id: old ? old.id : sid(),
        name: vn,
        color: /^#[0-9a-f]{6}$/i.test(String(v.color || '')) ? String(v.color).toLowerCase() : null,
        sku: str(v.sku, 60),
        parts: v.parts !== undefined ? this.ctx.cleanParts(v.parts) : old?.parts || [],
        shopVariantId: old?.shopVariantId || null,
      });
    }
    if (!variants.length) throw httpError(400, 'Mindestens eine Variante anlegen (z. B. „Standard“ oder die Farbe)');
    const shopIn = body.shop || {};
    const shop = {
      on: shopIn.on !== undefined ? Boolean(shopIn.on) : prev?.shop.on || false,
      visible: shopIn.visible !== undefined ? Boolean(shopIn.visible) : prev?.shop.visible ?? true,
      showSoldout: shopIn.showSoldout !== undefined ? Boolean(shopIn.showSoldout) : prev?.shop.showSoldout ?? true,
      maxQty: Math.max(1, Math.min(999, Math.round(num(shopIn.maxQty ?? prev?.shop.maxQty ?? 10)) || 10)),
      generatorId: str(shopIn.generatorId ?? prev?.shop.generatorId, 60),
      itemId: prev?.shop.itemId || null,
      url: prev?.shop.url || null,
      images: prev?.shop.images || {},
      syncedAt: prev?.shop.syncedAt || null,
      error: prev?.shop.error || null,
    };
    const images = Array.isArray(body.images) ? body.images.map((x) => String(x?.name || x)).filter((n) => IMG_RE.test(n) && fs.existsSync(path.join(IMG_DIR, n))).slice(0, 12) : prev?.images || [];
    const a = {
      id: prev?.id || sid(),
      nr: str(body.nr ?? prev?.nr, 40) || (prev?.nr || `ART-${String(++d.seq).padStart(4, '0')}`),
      name,
      category: str(body.category ?? prev?.category, 60),
      short: str(body.short ?? prev?.short, 300),
      description: str(String(body.description ?? prev?.description ?? '').replace(/\r/g, ''), 8000),
      specs: str(String(body.specs ?? prev?.specs ?? '').replace(/\r/g, ''), 2000),
      price: Math.max(0, Math.round(num(body.price ?? prev?.price) * 100) / 100),
      weightG: body.weightG !== undefined ? (num(body.weightG) > 0 ? Math.round(num(body.weightG) * 10) / 10 : null) : prev?.weightG ?? null,
      boxId: body.boxId !== undefined ? (body.boxId && this.ctx.boxes?.get(body.boxId) ? body.boxId : null) : prev?.boxId || null,
      images,
      shop,
      variants,
      createdAt: prev?.createdAt || now(),
      updatedAt: now(),
    };
    if (shop.on && a.price <= 0) throw httpError(400, 'Für den Shop braucht der Artikel einen Preis');
    // Mindestbestand je Variante liegt im Lager
    for (const v of variantsIn) {
      const nv = variants.find((x) => x.id === v?.id) || variants[variantsIn.indexOf(v)];
      if (nv && v?.min !== undefined && v.min !== '') this.ctx.stock.setMin?.(stockKey(a, nv), v.min);
    }
    if (prev) Object.assign(prev, a); else d.articles.push(a);
    // gelöschte Varianten: Lager-Schlüssel bleiben stehen (Bestand ist ja noch da), tauchen im Lager als „gelöscht“ auf
    this.save();
    const out = prev || a;
    if (out.shop.on || out.shop.itemId) this.syncShop(out.id).catch(() => {});
    return out;
  }

  create(body) { return this.view(this.save_(body)); }

  update(id, body) { return this.view(this.save_(body, id)); }

  async remove(id) {
    const a = this.get(id);
    if (a.shop.itemId) await this.unpublish(a).catch(() => {});
    d.articles = d.articles.filter((x) => x.id !== id);
    this.save();
    return { ok: true };
  }

  // ================================================================ Bilder

  addImage(buf) {
    if (!buf?.length) throw httpError(400, 'Kein Bild erhalten');
    if (buf.length > 8 * 1024 * 1024) throw httpError(413, 'Bild ist zu groß (höchstens 8 MB)');
    const ext = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg' : buf.slice(1, 4).toString() === 'PNG' ? 'png' : buf.slice(8, 12).toString() === 'WEBP' ? 'webp' : null;
    if (!ext) throw httpError(415, 'Bitte JPG, PNG oder WebP hochladen');
    fs.mkdirSync(IMG_DIR, { recursive: true });
    const name = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}.${ext}`;
    fs.writeFileSync(path.join(IMG_DIR, name), buf);
    return { name, url: `api/sales/items/images/${name}` };
  }

  imageFile(name) {
    if (!IMG_RE.test(String(name))) return null;
    const p = path.join(IMG_DIR, name);
    return fs.existsSync(p) ? p : null;
  }

  // ================================================================ Portal-Shop

  /** Artikel ins Portal übertragen (anlegen/ändern) bzw. dort entfernen, wenn er nicht mehr im Shop sein soll */
  async syncShop(id) {
    const portal = this.ctx.portal?.();
    const a = this.get(id);
    if (!portal?.on || !portal.shopArticles?.()) return { skipped: true };
    if (this.syncing.has(id)) return { busy: true };
    this.syncing.add(id);
    try {
      if (!a.shop.on) {
        if (a.shop.itemId) await this.unpublish(a);
        return { ok: true };
      }
      // Bilder hochladen, die das Portal noch nicht hat
      const names = [];
      for (const n of a.images) {
        if (!a.shop.images[n]) {
          const file = this.imageFile(n);
          if (!file) continue;
          const r = await portal.call('shop_image', { method: 'POST', raw: fs.readFileSync(file), timeout: 60_000 });
          a.shop.images[n] = r.name;
        }
        names.push(a.shop.images[n]);
      }
      const body = {
        id: a.shop.itemId || 0,
        pd_id: a.id,
        nr: a.nr, name: a.name, category: a.category, short: a.short, description: a.description, specs: a.specs,
        price: a.price, weight_g: this.ctx.weightOf?.(a) || a.weightG || 0, max_qty: a.shop.maxQty,
        visible: a.shop.visible, show_soldout: a.shop.showSoldout, generator_id: a.shop.generatorId || '',
        images: names,
        variants: a.variants.map((v) => ({
          id: v.shopVariantId || 0,
          pd_id: `${a.id}/${v.id}`,
          name: v.name,
          color: v.color || '',
          stock: this.ctx.stock.qty(stockKey(a, v)),
          min_stock: this.ctx.stock.itemOf?.(stockKey(a, v))?.min || 0,
          file: v.parts.length === 1 && /^[fp]:/.test(v.parts[0].ref) ? v.parts[0].ref : '',
        })),
      };
      let r;
      try {
        r = await portal.call('shop_item', { method: 'POST', json: body });
      } catch (err) {
        // Artikel wurde im Portal gelöscht: neu anlegen
        if (err.status === 422 && /nicht gefunden/i.test(err.message) && body.id) r = await portal.call('shop_item', { method: 'POST', json: { ...body, id: 0, variants: body.variants.map((v) => ({ ...v, id: 0 })) } });
        else throw err;
      }
      a.shop.itemId = r.item?.id || a.shop.itemId;
      a.shop.url = r.item?.slug ? `${portal.base?.() || ''}/shop.php?a=${encodeURIComponent(r.item.slug)}` : a.shop.url;
      for (const pv of r.item?.variants || []) {
        const vid = String(pv.pd_id || '').split('/')[1];
        const v = a.variants.find((x) => x.id === vid);
        if (v) v.shopVariantId = pv.id;
      }
      a.shop.syncedAt = now();
      a.shop.error = null;
      return { ok: true };
    } catch (err) {
      a.shop.error = err.message;
      throw err;
    } finally {
      this.syncing.delete(id);
      this.save();
    }
  }

  async unpublish(a) {
    const portal = this.ctx.portal?.();
    if (!portal?.on) return;
    await portal.call('shop_item_delete', { method: 'POST', json: { id: a.shop.itemId || 0, pd_id: a.id } });
    a.shop.itemId = null;
    a.shop.url = null;
    for (const v of a.variants) v.shopVariantId = null;
  }

  async syncAll() {
    const out = { ok: 0, errors: [] };
    for (const a of d.articles) {
      if (!a.shop.on && !a.shop.itemId) continue;
      try { await this.syncShop(a.id); out.ok += 1; } catch (err) { out.errors.push(`${a.name}: ${err.message}`); }
    }
    return out;
  }

  /** Bestand der Shop-Varianten melden (Schlüssel = PrintDock-Kennung der Variante) */
  async pushShopStock(keys = null) {
    const portal = this.ctx.portal?.();
    if (!portal?.on || !portal.shopArticles?.()) return null;
    const stock = {};
    for (const a of d.articles) {
      if (!a.shop.on || !a.shop.itemId) continue;
      for (const v of a.variants) {
        const k = stockKey(a, v);
        if (!keys || keys.includes(k)) stock[`${a.id}/${v.id}`] = Math.max(0, Math.floor(this.ctx.stock.qty(k)));
      }
    }
    if (!Object.keys(stock).length) return {};
    return portal.call('shop_stock_pd', { method: 'POST', json: { stock } });
  }

  // ================================================================ Übernahme bestehender Daten

  /** Shop-Artikel aus dem Portal einmalig übernehmen (Texte, Bilder-Verweise, Varianten mit Druckdatei und Bestand) */
  async importShop() {
    const portal = this.ctx.portal?.();
    if (!portal?.on || d.imported) return { skipped: true };
    const r = await portal.call('shop');
    let n = 0;
    for (const it of r.items || []) {
      if (it.pd_id && d.articles.some((a) => a.id === it.pd_id)) continue;
      const a = {
        id: sid(), nr: it.nr || `ART-${String(++d.seq).padStart(4, '0')}`, name: it.name, category: it.category || '', short: it.short || '',
        description: it.description || '', specs: it.specs || '', price: Number(it.price) || 0, weightG: Number(it.weight_g) || null, boxId: null,
        images: [],
        shop: { on: true, visible: Boolean(it.visible), showSoldout: Boolean(it.show_soldout), maxQty: it.max_qty || 10, generatorId: it.generator_id || '', itemId: it.id, url: it.url || null, images: {}, syncedAt: null, error: null },
        variants: (it.variants || []).map((v) => ({ id: sid(), name: v.name, color: v.color || null, sku: '', parts: v.file && this.ctx.resolveRef(v.file) ? [{ ref: v.file, qty: 1, perPlate: 1 }] : [], shopVariantId: v.id, _stock: v.stock, _min: v.min_stock })),
        createdAt: now(), updatedAt: now(),
      };
      // Bilder aus dem Portal holen, damit sie künftig in PrintDock liegen
      for (const [i, file] of (it.images || []).entries()) {
        try {
          const url = it.image_urls?.[i];
          if (!url) continue;
          const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
          if (!res.ok) continue;
          const img = this.addImage(Buffer.from(await res.arrayBuffer()));
          a.images.push(img.name);
          a.shop.images[img.name] = file;
        } catch { /* Bild bleibt im Portal */ }
      }
      for (const v of a.variants) {
        const k = stockKey(a, v);
        this.ctx.stock.importQty?.(k, v._stock || 0, v._min || 0);
        delete v._stock;
        delete v._min;
      }
      d.articles.push(a);
      n += 1;
    }
    d.imported = true;
    d.importedAt = now(); // ältere Shop-Bestellungen sind im übernommenen Bestand schon abgezogen
    this.save();
    // ab jetzt mit Kennung: das Portal erkennt die Artikel beim nächsten Abgleich wieder
    if (n) await this.syncAll().catch(() => {});
    return { imported: n };
  }

  /** Alte Etsy-Zuordnungen (Kanal-Artikel → Teile) in Artikel umwandeln: je Angebot ein Artikel, je Variante eine Variante */
  fromMappings(map, stock) {
    const groups = new Map();
    for (const [k, m] of Object.entries(map)) {
      if (!m?.parts?.length || m.article) continue;
      const g = m.listingId || m.title || k;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push([k, m]);
    }
    const refUse = new Map();
    for (const list of groups.values()) for (const [, m] of list) for (const p of m.parts) refUse.set(p.ref, (refUse.get(p.ref) || 0) + 1);
    let n = 0;
    for (const list of groups.values()) {
      const first = list[0][1];
      const a = {
        id: sid(), nr: `ART-${String(++d.seq).padStart(4, '0')}`, name: str(first.title, 120) || 'Artikel', category: '', short: '', description: '', specs: '',
        price: 0, weightG: first.weightG ?? null, boxId: first.boxId || null, images: [],
        shop: { on: false, visible: true, showSoldout: true, maxQty: 10, generatorId: '', itemId: null, url: null, images: {}, syncedAt: null, error: null },
        variants: [], createdAt: now(), updatedAt: now(),
      };
      for (const [k, m] of list) {
        const v = { id: sid(), name: str(m.variant, 60) || 'Standard', color: null, sku: '', parts: m.parts, shopVariantId: null };
        a.variants.push(v);
        // Lager: ein einzelnes Teil, das nur hier vorkommt, wird zum Bestand der Variante
        if (m.parts.length === 1 && m.parts[0].qty === 1 && refUse.get(m.parts[0].ref) === 1) stock.rekey?.(m.parts[0].ref, stockKey(a, v));
        map[k] = { article: a.id, variant: v.id, variantLabel: m.variant || '', listingId: m.listingId || null, stockMode: m.stockMode || 'off', fixedQty: m.fixedQty ?? 10, stockState: m.stockState || null, title: m.title, at: m.at };
      }
      d.articles.push(a);
      n += 1;
    }
    if (n) db.save();
    return n;
  }
}

module.exports = { Articles, stockKey };

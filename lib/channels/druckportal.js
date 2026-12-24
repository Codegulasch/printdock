// Zwei Verkaufskanäle aus dem eigenen Druckportal – laufen über dessen Verbindung, ohne eigene Zugangsdaten:
//   shop    Portal-Shop: bezahlte Bestellungen fertiger Artikel (Artikel-Varianten aus PrintDock, Kennung "a:<Artikel>/<Variante>")
//   portal  Auftragsdruck: Anfragen ab „bestätigt“ (Angebot angenommen) – gedruckt wird, was der Kunde hochgeladen hat
//
// Die Verbindung kommt per setPortal() aus server.js.

let portal = null;
const setPortal = (p) => { portal = p; };
const ready = () => Boolean(portal?.on);
// Shop als Verkaufskanal erst ab Portal 1.8 (Artikel kommen aus PrintDock, Bestellungen tragen deren Kennung)
const shopReady = () => Boolean(portal?.on && portal.shopArticles?.());
const httpError = (status, message) => Object.assign(new Error(message), { status });

const CARRIERS = [['dhl-germany', 'DHL Paket'], ['deutsch-post', 'Deutsche Post'], ['hermes-de', 'Hermes'], ['dpd-de', 'DPD'], ['gls', 'GLS'], ['ups', 'UPS'], ['other', 'Andere']].map(([value, label]) => ({ value, label }));
const money = (v) => Math.round((Number(v) || 0) * 100) / 100;
const iso = (v) => (v ? new Date(v).toISOString() : null);
const need = () => { if (!ready()) throw httpError(409, 'Druckportal ist nicht verbunden (Webseiten → Verbindung)'); };

// ---------------------------------------------------------------- Portal-Shop

const SHOP_PAID = ['bezahlt', 'versendet', 'abgeholt'];

function normShop(o) {
  const c = o.customer || {};
  return {
    extId: String(o.id),
    number: o.number,
    createdAt: iso(o.created_at),
    updatedAt: iso(o.paid_at || o.created_at),
    paid: SHOP_PAID.includes(o.status),
    shipped: o.status === 'versendet' || o.status === 'abgeholt',
    cancelled: o.status === 'storniert' || o.status === 'abgelaufen',
    pickup: o.delivery === 'abholung',
    buyer: {
      name: String(c.name || '').slice(0, 120), email: String(c.email || '').slice(0, 200),
      street: String(c.street || '').slice(0, 200), street2: '', zip: String(c.zip || '').slice(0, 20), city: String(c.city || '').slice(0, 100), state: '',
      country: String(c.country || 'DE').slice(0, 2).toUpperCase(),
    },
    items: (o.items || []).map((it) => ({
      key: it.pd_id ? `a:${it.pd_id}` : `sv:${it.variant_id}`,
      extId: String(it.variant_id || ''),
      listingId: null,
      sku: '',
      title: String(it.name || '').slice(0, 200),
      variant: it.variant && it.variant !== 'Standard' ? String(it.variant).slice(0, 200) : '',
      qty: Math.max(1, Number(it.qty) || 1),
      price: money(it.price),
      shipBy: null,
      personalization: '',
    })),
    currency: 'EUR',
    total: money(o.total),
    shipping: money(o.ship_price),
    note: [o.delivery === 'abholung' ? 'Abholung' : '', o.note || ''].filter(Boolean).join(' – ').slice(0, 2000),
    gift: false,
    giftMessage: '',
    url: portal ? `${portal.base()}/admin/shop.php?f=alle` : null,
  };
}

const shop = {
  meta: {
    id: 'shop',
    label: 'Portal-Shop',
    hint: 'Bezahlte Bestellungen aus dem Shop deines Druckportals. Läuft über die Verbindung zum Druckportal – keine eigenen Zugangsdaten nötig. Die Artikel pflegst du unter Geschäft → Artikel.',
    fields: [],
    carriers: CARRIERS,
    oauth: false,
    internal: true,
    preferStock: true, // verkauft wird, was im Lager liegt
  },
  ready: shopReady,
  async fetchOrders(cfg, auth, { open = true, max = 200 } = {}) {
    if (!shopReady()) throw httpError(409, 'Der Portal-Shop braucht Druckportal 1.8 oder neuer');
    const r = await portal.call('shop_orders', { query: open ? { status: 'bezahlt', limit: '200' } : { limit: String(Math.min(500, max)) } });
    return (r.orders || []).map(normShop);
  },
  async ship(cfg, auth, extId, { code = '', order = null } = {}) {
    need();
    await portal.call('shop_order_status', { method: 'POST', json: { id: Number(extId), status: order?.pickup ? 'abgeholt' : 'versendet', tracking: code || '', notify: true } });
    return null;
  },
  async test() { need(); await portal.test(); return { ok: true }; },
};

// ---------------------------------------------------------------- Auftragsdruck

const PORTAL_TAKEN = ['bestaetigt', 'im_druck', 'versendet', 'abgeschlossen', 'storniert'];

function normPortal(o) {
  const c = o.customer || {};
  const files = (o.items || []).map((it) => `${it.qty > 1 ? `${it.qty}× ` : ''}${it.filename}${it.material ? ` (${[it.material, it.colors].filter(Boolean).join(', ')})` : ''}`);
  const price = o.offer?.price ?? o.estimate?.max ?? 0;
  const ship = o.offer?.shipping ?? o.estimate?.shipping ?? 0;
  return {
    extId: String(o.id),
    number: o.number,
    createdAt: iso(o.created_at),
    updatedAt: iso(o.updated_at),
    paid: o.status !== 'storniert', // angenommenes Angebot: gilt als Auftrag (Zahlung siehe paidAt)
    paidAt: iso(o.paid_at),
    shipped: o.status === 'versendet' || o.status === 'abgeschlossen',
    cancelled: o.status === 'storniert',
    buyer: { name: String(c.name || '').slice(0, 120), email: String(c.email || '').slice(0, 200), company: String(c.company || '').slice(0, 120), phone: String(c.phone || '').slice(0, 40), street: '', street2: '', zip: '', city: '', state: '', country: 'DE' },
    items: [{ key: 'auftragsdruck', extId: String(o.id), listingId: null, sku: '', title: `3D-Druck nach Auftrag ${o.number}`, variant: files.join(' · ').slice(0, 200), qty: 1, price: money(price), shipBy: null, personalization: '' }],
    files,
    currency: 'EUR',
    total: money(price + ship),
    shipping: money(ship),
    note: String(o.note || '').slice(0, 2000),
    gift: false,
    giftMessage: '',
    url: o.status_url || null,
    productionId: portal?.decorate?.(o)?.pd?.id || null,
  };
}

const portalOrders = {
  meta: {
    id: 'portal',
    label: 'Druckportal',
    hint: 'Aufträge aus dem Auftragsdruck deines Druckportals, sobald der Kunde das Angebot angenommen hat – mit Rechnung, Versand und Kundenkarte wie bei allen Bestellungen. Gedruckt wird, was der Kunde hochgeladen hat (Auftrag anlegen übernimmt die Dateien).',
    fields: [],
    carriers: CARRIERS,
    oauth: false,
    internal: true,
    noMapping: true, // keine Artikel: die Dateien kommen aus der Anfrage
  },
  ready,
  async fetchOrders(cfg, auth, { open = true } = {}) {
    need();
    const r = await portal.call('orders', { query: { status: (open ? ['bestaetigt', 'im_druck'] : PORTAL_TAKEN).join(','), items: '1' } });
    return (r.orders || []).map(normPortal);
  },
  async ship(cfg, auth, extId, { code = '' } = {}) {
    need();
    await portal.call('status', { method: 'POST', json: { id: Number(extId), status: 'versendet', tracking: code || '', notify: true, public: true } });
    portal.markStatus?.(extId, 'versendet');
    return null;
  },
  /** Auftrag in PrintDock anlegen: Dateien der Anfrage übernehmen */
  async createProduction(extId) {
    need();
    const r = await portal.takeOver(extId);
    return r?.pd?.id || portal.decorate({ id: Number(extId) })?.pd?.id || null;
  },
  async test() { need(); await portal.test(); return { ok: true }; },
};

module.exports = { setPortal, shop, portal: portalOrders };

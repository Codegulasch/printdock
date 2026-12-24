// Verkaufskanal Etsy (Open API v3)
//
// Verbindung: eigene Etsy-App des Shop-Inhabers (Keystring + Shared Secret aus „Your Apps“),
// Anmeldung per OAuth 2.0 mit PKCE. Zugriffstoken gilt 1 Stunde, Refresh-Token 90 Tage –
// PrintDock erneuert beides selbst, solange es mindestens alle 90 Tage abruft.
//
// Benutzt:
//   GET  /users/me                                   → user_id, shop_id
//   GET  /shops/{shop_id}                            → Shop-Name
//   GET  /shops/{shop_id}/receipts                   → Bestellungen („Receipts“)
//   POST /shops/{shop_id}/receipts/{id}/tracking     → Versand + Sendungsnummer melden
//   GET/PUT /listings/{listing_id}/inventory         → Bestand abgleichen (optional je Artikel)
//
// Für Tests lassen sich die Adressen über ETSY_API_BASE / ETSY_CONNECT_URL umbiegen.

const crypto = require('crypto');

const API = (process.env.ETSY_API_BASE || 'https://api.etsy.com').replace(/\/$/, '');
const CONNECT = process.env.ETSY_CONNECT_URL || 'https://www.etsy.com/oauth/connect';
const SCOPES = ['transactions_r', 'transactions_w', 'shops_r', 'listings_r', 'listings_w'];
const TIMEOUT = 20000;

// Versanddienstleister (Werte für carrier_name laut Etsy-Doku), deutsche zuerst
const CARRIERS = [
  ['dhl-germany', 'DHL Paket'],
  ['deutsch-post', 'Deutsche Post'],
  ['hermes-de', 'Hermes'],
  ['dpd-de', 'DPD'],
  ['gls', 'GLS'],
  ['ups', 'UPS'],
  ['dhl', 'DHL Express'],
  ['austrian-post', 'Österreichische Post'],
  ['swiss-post', 'Schweizer Post'],
  ['other', 'Anderer'],
];

const httpError = (status, message) => Object.assign(new Error(message), { status });
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const money = (m) => (m && m.divisor ? Math.round((Number(m.amount) / Number(m.divisor)) * 100) / 100 : 0);
const iso = (sec) => (sec ? new Date(Number(sec) * 1000).toISOString() : null);

const meta = {
  id: 'etsy',
  label: 'Etsy',
  hint: 'Bestellungen aus deinem Etsy-Shop abholen und Versand mit Sendungsnummer zurückmelden. Du brauchst dafür eine eigene Etsy-App (kostenlos, nur für deinen Shop).',
  fields: [
    { key: 'keystring', label: 'Keystring (API Key)', required: true },
    { key: 'secret', label: 'Shared Secret', secret: true, required: true },
    { key: 'redirectUri', label: 'Rücksprung-Adresse (Redirect URI)' },
  ],
  carriers: CARRIERS.map(([value, label]) => ({ value, label })),
  oauth: true,
};

function apiKey(cfg) {
  if (!cfg.keystring || !cfg.secret) throw httpError(400, 'Keystring und Shared Secret fehlen');
  return `${cfg.keystring}:${cfg.secret}`;
}

async function request(url, opts = {}) {
  let res;
  try {
    res = await fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT) });
  } catch (err) {
    throw httpError(502, `Etsy nicht erreichbar: ${err.cause?.code || err.message}`);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const why = data?.error_description || data?.error || text.slice(0, 200) || res.statusText;
    if (res.status === 401) throw httpError(401, `Etsy: Anmeldung abgelaufen oder ungültig (${why}) – bitte neu verbinden`);
    if (res.status === 403) throw httpError(403, `Etsy: Zugriff verweigert (${why})`);
    if (res.status === 429) throw httpError(429, 'Etsy: zu viele Anfragen – später nochmal');
    throw httpError(res.status >= 500 ? 502 : 400, `Etsy: ${why}`);
  }
  return data;
}

// ------------------------------------------------------------------ Anmeldung (OAuth 2.0 + PKCE)

/** Link zur Etsy-Anmeldung; state und verifier merkt sich der Aufrufer */
function authStart(cfg, redirectUri) {
  if (!cfg.keystring) throw httpError(400, 'Keystring fehlt');
  if (!redirectUri) throw httpError(400, 'Rücksprung-Adresse fehlt');
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(18));
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.keystring,
    redirect_uri: redirectUri,
    scope: SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return { url: `${CONNECT}?${q}`, state, verifier };
}

function tokenResult(data) {
  if (!data?.access_token) throw httpError(502, 'Etsy hat kein Zugriffstoken geliefert');
  const now = Date.now();
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    expiresAt: new Date(now + (Number(data.expires_in) || 3600) * 1000).toISOString(),
    refreshUntil: new Date(now + 90 * 864e5).toISOString(),
    userId: String(data.access_token).split('.')[0],
  };
}

async function token(cfg, params) {
  return tokenResult(await request(`${API}/v3/public/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-api-key': apiKey(cfg) },
    body: new URLSearchParams({ client_id: cfg.keystring, ...params }),
  }));
}

/** Code aus dem Rücksprung gegen Tokens tauschen und den Shop ermitteln */
async function authFinish(cfg, { code, verifier, redirectUri }) {
  const auth = await token(cfg, { grant_type: 'authorization_code', redirect_uri: redirectUri, code, code_verifier: verifier });
  const me = await request(`${API}/v3/application/users/me`, { headers: headers(cfg, auth) });
  if (!me?.shop_id) throw httpError(400, 'Zu diesem Etsy-Konto gibt es keinen Shop');
  auth.shopId = String(me.shop_id);
  auth.userId = String(me.user_id || auth.userId);
  try {
    const shop = await request(`${API}/v3/application/shops/${auth.shopId}`, { headers: headers(cfg, auth) });
    auth.shopName = shop?.shop_name || '';
    auth.shopUrl = shop?.url || '';
  } catch {
    auth.shopName = '';
  }
  return auth;
}

function headers(cfg, auth) {
  return { 'x-api-key': apiKey(cfg), Authorization: `Bearer ${auth.access}`, Accept: 'application/json' };
}

/** Gültiges Zugriffstoken sicherstellen; liefert ggf. neue Tokens (Aufrufer speichert) */
async function ensureToken(cfg, auth) {
  if (!auth?.refresh) throw httpError(401, 'Etsy ist nicht verbunden');
  if (auth.access && Date.parse(auth.expiresAt) - Date.now() > 120_000) return null;
  let next;
  try {
    next = await token(cfg, { grant_type: 'refresh_token', refresh_token: auth.refresh });
  } catch (err) {
    if (err.status === 400 || err.status === 401) throw httpError(401, 'Etsy-Anmeldung ist abgelaufen oder wurde widerrufen – bitte neu verbinden');
    throw err;
  }
  return { ...auth, ...next, userId: auth.userId, shopId: auth.shopId, shopName: auth.shopName, shopUrl: auth.shopUrl };
}

// ------------------------------------------------------------------ Bestellungen

/** Etsy-Receipt → einheitliche Bestellung */
function normalize(r) {
  const tx = r.transactions || [];
  const items = tx.map((t) => {
    const isPers = (v) => /personali/i.test(v.formatted_name || '');
    const variant = (t.variations || []).filter((v) => !isPers(v)).map((v) => `${v.formatted_name}: ${v.formatted_value}`).join(', ');
    const key = t.sku ? `sku:${t.sku}` : `l:${t.listing_id}:${t.product_id || 0}`;
    return {
      extId: String(t.transaction_id),
      key,
      listingId: t.listing_id ? String(t.listing_id) : null,
      sku: t.sku || '',
      title: String(t.title || '').slice(0, 200),
      variant: variant.slice(0, 200),
      qty: Math.max(1, Number(t.quantity) || 1),
      price: money(t.price),
      shipBy: t.expected_ship_date ? iso(t.expected_ship_date) : null,
      personalization: (t.variations || []).filter(isPers).map((v) => v.formatted_value).join(' · ').slice(0, 500),
    };
  });
  const st = String(r.status || '').toLowerCase();
  const shipBy = items.map((i) => i.shipBy).filter(Boolean).sort()[0] || null;
  return {
    extId: String(r.receipt_id),
    number: String(r.receipt_id),
    createdAt: iso(r.create_timestamp || r.created_timestamp),
    updatedAt: iso(r.updated_timestamp || r.update_timestamp),
    paid: Boolean(r.is_paid) || ['paid', 'completed'].includes(st),
    shipped: Boolean(r.is_shipped) || st === 'completed',
    cancelled: st === 'canceled' || st === 'cancelled' || st === 'fully refunded',
    buyer: {
      name: String(r.name || '').slice(0, 120),
      email: String(r.buyer_email || '').slice(0, 200),
      street: String(r.first_line || '').slice(0, 200),
      street2: String(r.second_line || '').slice(0, 200),
      zip: String(r.zip || '').slice(0, 20),
      city: String(r.city || '').slice(0, 100),
      state: String(r.state || '').slice(0, 100),
      country: String(r.country_iso || '').slice(0, 2),
    },
    items,
    currency: r.grandtotal?.currency_code || 'EUR',
    total: money(r.grandtotal),
    shipping: money(r.total_shipping_cost),
    note: String(r.message_from_buyer || '').slice(0, 2000),
    gift: Boolean(r.is_gift),
    giftMessage: String(r.gift_message || '').slice(0, 500),
    shipBy,
    url: `https://www.etsy.com/your/orders/sold?order_id=${r.receipt_id}`,
  };
}

/**
 * Bestellungen holen.
 *   open: nur bezahlt + noch nicht versendet (Erstabruf)
 *   since: zusätzlich alles, was sich seitdem geändert hat (Status abgleichen)
 */
async function fetchOrders(cfg, auth, { open = true, since = null, max = 500 } = {}) {
  const out = [];
  for (let offset = 0; offset < max; offset += 100) {
    const q = new URLSearchParams({ limit: '100', offset: String(offset), sort_on: 'updated', sort_order: 'desc' });
    if (open) { q.set('was_paid', 'true'); q.set('was_shipped', 'false'); }
    if (since) q.set('min_last_modified', String(Math.floor(Date.parse(since) / 1000)));
    const r = await request(`${API}/v3/application/shops/${auth.shopId}/receipts?${q}`, { headers: headers(cfg, auth) });
    const list = r?.results || [];
    out.push(...list.map(normalize));
    if (list.length < 100) break;
  }
  return out;
}

/** Versand melden (Etsy schickt dem Käufer dann die Versandmail) */
async function ship(cfg, auth, extId, { code = '', carrier = 'other' } = {}) {
  const body = new URLSearchParams({ send_bcc: 'false' });
  if (code) {
    body.set('tracking_code', code);
    body.set('carrier_name', CARRIERS.some(([v]) => v === carrier) ? carrier : 'other');
  }
  const r = await request(`${API}/v3/application/shops/${auth.shopId}/receipts/${encodeURIComponent(extId)}/tracking`, {
    method: 'POST',
    headers: { ...headers(cfg, auth), 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  return r ? normalize(r) : null;
}

/**
 * Bestand eines Artikels bei Etsy setzen.
 * Etsy erwartet beim Ändern immer das komplette Inventar des Angebots → holen, Menge ändern, zurückschreiben.
 * Hängt die Menge nicht von der Variante ab (quantity_on_property leer), gilt sie für alle Varianten.
 */
async function setStock(cfg, auth, { listingId, key }, quantity) {
  if (!listingId) throw httpError(400, 'Zu diesem Artikel kennt PrintDock die Etsy-Angebotsnummer noch nicht (kommt mit der nächsten Bestellung)');
  const url = `${API}/v3/application/listings/${encodeURIComponent(listingId)}/inventory`;
  let inv;
  try {
    inv = await request(url, { headers: headers(cfg, auth) });
  } catch (err) {
    if (err.status === 403) throw httpError(403, 'Etsy: Für den Bestandsabgleich fehlt die Berechtigung – bitte unter Kanäle „Neu verbinden“');
    throw err;
  }
  const q = Math.max(0, Math.min(999, Math.round(Number(quantity) || 0)));
  const products = (inv?.products || []).filter((p) => !p.is_deleted);
  const perVariant = (inv?.quantity_on_property || []).length > 0;
  const [kind, , b] = String(key).split(':');
  const hit = (p) => (kind === 'sku' ? p.sku === String(key).slice(4) : Number(b) ? String(p.product_id) === String(b) : true);
  if (perVariant && !products.some(hit)) throw httpError(404, 'Etsy: Variante im Angebot nicht gefunden (SKU geändert?)');
  const body = {
    products: products.map((p) => ({
      sku: p.sku || '',
      property_values: (p.property_values || []).map((v) => ({ property_id: v.property_id, value_ids: v.value_ids, scale_id: v.scale_id ?? null, property_name: v.property_name, values: v.values })),
      offerings: (p.offerings || []).filter((o) => !o.is_deleted).map((o) => ({ price: money(o.price), quantity: !perVariant || hit(p) ? q : o.quantity, is_enabled: o.is_enabled })),
    })),
    price_on_property: inv?.price_on_property || [],
    quantity_on_property: inv?.quantity_on_property || [],
    sku_on_property: inv?.sku_on_property || [],
  };
  await request(url, { method: 'PUT', headers: { ...headers(cfg, auth), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { quantity: q };
}

async function test(cfg, auth) {
  const me = await request(`${API}/v3/application/users/me`, { headers: headers(cfg, auth) });
  return { ok: true, shopId: String(me?.shop_id || auth.shopId || '') };
}

module.exports = { meta, authStart, authFinish, ensureToken, fetchOrders, ship, setStock, test, normalize };
